#!/usr/bin/env node
/* eslint-disable no-console, max-len, no-await-in-loop, no-restricted-syntax */
/**
 * skills/replica/scripts/test/actions-row.test.mjs — a menu whose rows are pressed as a whole: the arrow of each entry lets the press through (`pointer-events: none`) and the entry's own
 * link lies there. Each entry is used and its panel recorded; what something else covers is still out of reach, and an entry that says it changes something is never pressed.
 *   node test/actions-row.test.mjs
 */
import assert from 'node:assert/strict'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { compareActions, nameOf, sayAction, sayUnused } from '../actions-compare.mjs'; import { watchScript } from '../actions-in-page.mjs'; import { recordActions } from '../actions-use.mjs';

let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${String(e.message).slice(0, 1500)}`); } };
const done = () => { console.log(failed ? `\nactions-row: ${failed} check(s) failed` : '\nactions-row: all checks passed'); process.exit(failed ? 1 : 0); };
try { await import('playwright'); } catch { console.log('skip  actions-row (playwright not importable from the scripts dir)'); done(); }
const { newContext, openBrowser } = await import('../../../stardust/scripts/browser.mjs'); const root = mkdtempSync(join(tmpdir(), 'row-')); const browser = await openBrowser({ mode: 'chrome' });

const NAMES = ['Plants', 'Gardens', 'School visits', 'Projects', 'Support us'];
/** how: `opens` = a press on the row opens its panel; `leads` = nothing opens, the row is only a link; `covered` = a sheet lies over the menu; last: the name of one more entry. */
const html = (how, last) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>t</title><style>body{margin:0;font:16px/20px Arial}ul{margin:0;padding:0}li{list-style:none}[hidden]{display:none!important}
  #m{position:fixed;inset:60px 0 0;background:#fff}.row{position:relative;margin:0 20px}.row a{display:block;padding:14px 0}.row button{position:absolute;top:12px;right:0;width:24px;height:24px;border:0;background:#7a5;pointer-events:none}
  .in .row{visibility:hidden;height:0;overflow:hidden}.p{position:absolute;inset:0;background:#efe;padding:10px}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}#c{position:absolute;inset:0;background:#0001}</style>
  <header style="height:60px"><button id="o" aria-expanded="false">Menu</button><div id="m" hidden><ul>${[...NAMES, ...(last ? [last] : [])].map((n) => `<li><div class="row"><a href="/${n.toLowerCase().replace(' ', '-')}">${n}</a><button aria-expanded="false"><span class="sr">Toggle ${n} submenu</span></button></div><div class="p" hidden><button class="b">Back</button><p>All of ${n}</p><a href="/x">One of ${n}</a></div></li>`).join('')}</ul>${how === 'covered' ? '<div id="c"></div>' : ''}</div></header>
  <main><h1>Home</h1><p>Words of the page</p></main><script>const q=(s)=>[...document.querySelectorAll(s)];const u=q('ul')[0];const shut=()=>{q('.p').forEach((p)=>{p.hidden=true});u.className=''};o.onclick=()=>{m.hidden=!m.hidden;shut()};q('.b').forEach((b)=>{b.onclick=shut});
  ${how === 'leads' ? '' : "q('.row').forEach((r)=>{r.onclick=(e)=>{e.preventDefault();shut();r.nextElementSibling.hidden=false;u.className='in'}})"}</script>`;
let n = 0; const use = async (how, last, width = 360) => {
  const c = await newContext(browser, { viewport: { width, height: 800 } }); const p = await c.newPage(); const pressed = []; await p.addInitScript(watchScript()); await p.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: html(how, last) })); await p.goto('http://a.test/');
  const click = p.mouse.click.bind(p.mouse); p.mouse.click = async (x, y, o) => { pressed.push(await p.evaluate(([a, b]) => document.elementFromPoint(a, b)?.closest('a,button')?.textContent || '', [x, y])); return click(x, y, o); };
  n += 1; const r = await recordActions(p, join(root, String(n)), { width }); await c.close(); return { r, pressed, inside: r.controls.find((x) => nameOf(x) === 'Menu').inside || [] };
};
const texts = (c) => (c.did?.appeared || []).map((x) => x.t); const compare = (l, b) => compareActions(l, b, { place: (h) => new URL(h, 'http://a.test').pathname }).problems.map(sayAction).join('\n'); let live = null;

for (const width of [360, 1440]) await check(`each entry is used and shows its own panel, at ${width}`, async () => {
  const { r, inside } = await use('opens', null, width); if (width === 360) live = r;
  for (const name of NAMES) { const c = inside.find((x) => nameOf(x) === name); assert.ok(c?.did, `${name}: ${c?.unused}`); assert.ok(texts(c).includes(`All of ${name}`), `${name}: ${texts(c)}`); }
});
await check('a copy whose rows only lead to another page is told apart from one whose rows open', async () => {
  const { r, inside } = await use('leads'); assert.match(inside[0].did?.goes || String(inside[0].unused), /\/plants$/); assert.match(compare(live, r), /Plants/); assert.equal(compare(live, live), '');
});
await check('with something else over the menu its entries are out of reach', async () => { const { inside } = await use('covered'); assert.deepEqual([...new Set(inside.map((x) => x.unused))], ['out of reach']); const over = inside.map((x) => x.over?.by).filter(Boolean); assert.ok(over.length >= 3, 'after three of a list the others are not tried'); assert.deepEqual([...new Set(over)], ['div#c']); assert.match(inside[0].over.at.join(), /^\d+,\d+$/); });
await check('what lies over a control is named with its block and its section, and the fault says it; one that can be pressed has nothing over it', async () => {
  const page = (z) => `<!doctype html><title>t</title><style>body{margin:0}</style><main><div class="section"><p>One</p></div><div class="section"><div class="columns block" data-block-name="columns" style="position:relative;height:100px"><div class="row last more" style="position:absolute;inset:0 0 -80px;${z}"></div></div></div></main><footer data-block-name="footer"><button style="position:relative;z-index:1" onclick="c.hidden=!c.hidden">Country</button><p id="c" hidden>Every country</p><button style="display:block;margin-top:200px" onclick="f.hidden=!f.hidden">Free</button><p id="f" hidden>Free words</p></footer>`;
  const one = async (z) => { const c = await newContext(browser, { viewport: { width: 800, height: 600 } }); const p = await c.newPage(); await p.addInitScript(watchScript()); await p.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: page(z) })); await p.goto('http://a.test/'); n += 1; const r = await recordActions(p, join(root, String(n)), { width: 800 }); await c.close(); return r; };
  const there = await one('z-index:0'); const here = await one('z-index:2'); const of = (r, t) => r.controls.find((x) => nameOf(x) === t); assert.ok(of(there, 'Country').did); assert.equal(of(there, 'Country').over, undefined); assert.equal(of(here, 'Free').over, undefined);
  assert.equal(of(here, 'Country').unused, 'out of reach'); assert.equal(of(here, 'Country').over.by, 'div.row.last (in the block "columns", section 2 of 2)'); const [x, y] = of(here, 'Country').over.at; assert.equal(compare(there, here), `action "Country" cannot be used: out of reach, div.row.last (in the block "columns", section 2 of 2) lies over it at ${x}, ${y}`);
  assert.equal(sayUnused({ unused: 'out of reach', over: { by: 'it does not show' } }), 'out of reach, it does not show'); assert.equal(sayUnused({ unused: 'no time left' }), 'no time left');
});
await check('an entry whose link says that it changes something is not pressed', async () => { const { inside, pressed } = await use('opens', 'Tickets'); assert.ok(!pressed.includes('Tickets'), pressed.join()); const c = inside.find((x) => nameOf(x) === 'Tickets'); assert.ok(c && !c.did, JSON.stringify(c)); });
await browser.close(); rmSync(root, { recursive: true, force: true }); done();
