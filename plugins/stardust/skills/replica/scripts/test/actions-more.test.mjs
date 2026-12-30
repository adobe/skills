#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * A button for more that stands below what its press brought: many pages make a new one after each press, others move the same one down. Both are recorded alike and used again; a second
 * press that brings nothing is still told. Real Chrome, no server.   node test/actions-more.test.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compareActions, nameOf, sayAction } from '../actions-compare.mjs';
import { newButton, recordActions } from '../actions-use.mjs';

const row = (id, t, y) => ({ id, k: 'text', t, x: 20, y, w: 200, h: 20 }); const more = { text: 'See more' }; const was = row(7, 'See more', 500); const a = { rows: { 7: was } }; const at = [100, 510];
const d = (y, dy = 60) => ({ appeared: [row(9, 'Another one', y)], gone: [], moved: [{ id: 7, dx: 0, dy }, { id: 8, dx: 0, dy }], media: [], scroll: 0 });
const got = newButton(more, a, d(500), at); assert.deepEqual([got.appeared.at(-1), got.gone, got.moved, got.stays], [row(7, 'See more', 560), [was], [{ id: 8, dx: 0, dy: 60 }], true]);
for (const [what, x] of [['another button', newButton({ text: 'Open' }, a, d(500), at)], ['nothing came', newButton(more, a, { ...d(500), appeared: [] }, at)], ['what came stands below it', newButton(more, a, d(700), at)], ['it moved up', newButton(more, a, d(300, -60), at)], ['another list\'s button of the same name', newButton(more, a, d(500), [100, 900])]]) assert.equal(x.stays, undefined, what);

const { newContext, openBrowser } = await import('../../../stardust/scripts/browser.mjs'); let browser; try { browser = await openBrowser({ mode: 'chrome' }); } catch { console.log('skip  actions-more (playwright not importable from the scripts dir)'); process.exit(0); }
const root = mkdtempSync(join(tmpdir(), 'actions-more-')); let n = 0;
// fresh: a new button after each press; pages: so many presses bring something, `stays`: the button is still there after them
const site = ({ fresh = false, pages = 2, stays = false }) => `<main><h1>Home</h1><p>Words of the page</p><div id="l"></div></main><p>Words below the list</p><script>
  let shown=0;let page=0;const make=()=>{const b=document.createElement('button');b.id='m';b.innerHTML='<span>See more</span>';b.onclick=more;return b};
  const put=()=>{const old=document.getElementById('m');if(${fresh})old?.remove();for(let i=0;i<4;i+=1){shown+=1;l.insertAdjacentHTML('beforeend','<p style="height:60px;margin:0">Recipe number '+shown+' with its words</p>')}
    const b=${fresh}?make():old||make();if(page<${pages}||${stays})l.append(b);else b.remove()};
  function more(){page+=1;if(page<=${pages})put()} put()</script>`;
const use = async (how) => {
  const c = await newContext(browser, { viewport: { width: 1440, height: 900 } }); const p = await c.newPage();
  await p.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><meta charset="utf-8"><title>t</title><style>body{margin:0;font:16px/20px Arial}main{padding:60px 20px}</style>${site(how)}</html>` }));
  await p.goto('http://a.test/'); n += 1; const r = await recordActions(p, join(root, String(n)), { width: 1440 }); await c.close(); return r;
};
const say = (l, b) => compareActions(l, b, { place: (h) => new URL(h, 'http://a.test/').pathname }).problems.map(sayAction); const first = (r) => r.controls.find((x) => nameOf(x) === 'See more');
try {
  const [fresh, same, dead] = await Promise.all([use({ fresh: true }), use({}), use({ pages: 1, stays: true })]);
  assert.deepEqual([fresh, same].map((r) => [first(r).did.appeared.length, first(r).did.gone.length, first(r).inside.map(nameOf), first(r).inside[0].did.appeared.length]), Array(2).fill([5, 1, ['See more'], 4]), 'both used twice, both alike');
  assert.deepEqual([say(fresh, same), say(same, fresh)], [[], []]); console.log('✓ a new button and one that moves down are the same');
  assert.match(say(fresh, dead).join('\n'), /See more › See more" does nothing/); assert.match(say(same, dead).join('\n'), /See more › See more" does nothing/); console.log('✓ a second press that brings nothing is told');
} catch (e) { console.log(`✗ ${e.message.slice(0, 1500)}`); process.exitCode = 1; } finally { await browser.close(); rmSync(root, { recursive: true, force: true }); }
console.log(process.exitCode ? 'actions-more: failed' : 'actions-more: all checks passed');
