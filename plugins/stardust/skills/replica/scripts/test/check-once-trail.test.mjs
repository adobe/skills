// The trail back up (breadcrumb) is another one on every page. Pages that differ in their header by it alone share their menus: the freeze uses those once. A trail with a control in it is part of the
// header like the rest, and so is a menu whose box only says that a trail follows. What the trail leads to is still compared on every page. Run: node plugins/stardust/skills/replica/scripts/test/check-once-trail.test.mjs
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { siteFixture } from './lib/check-fixture.mjs';

const TRAILS = { home: [], cats: ['Advice'], dogs: ['Rehome', 'Meet them'], folded: ['Rehome'] }; const path = (t) => `/${t.toLowerCase().replace(/ /g, '-')}`; let wrong = '';
const menu = (more) => `<nav class="site has-breadcrumb"><button aria-expanded="false" onclick="const o=this.getAttribute('aria-expanded')!=='true';this.setAttribute('aria-expanded',o);this.nextElementSibling.hidden=!o">Menu</button><ul hidden><li><a href="/tickets">Tickets</a></li><li><a href="/shop">Shop</a></li>${more}</ul></nav>`;
const trail = (p, side) => (TRAILS[p].length ? `<nav aria-label="Breadcrumb"><ol><li><a href="/home">Home</a></li>${p === 'folded' ? '<li><button onclick="this.nextElementSibling.hidden=!this.nextElementSibling.hidden">…</button><span hidden>Everything else</span></li>' : ''}${TRAILS[p].map((t) => `<li><a href="${side === 'build' && wrong === p ? '/elsewhere' : path(t)}">${t}</a></li>`).join('')}<li>${p}</li></ol></nav>` : '');
const s = await siteFixture('check-once-trail', { slugs: Object.keys(TRAILS), width: '1440', css: 'body{margin:0;font:16px/1.5 Arial}header{height:160px;padding:20px}main{padding:20px}ol{display:flex;gap:20px;list-style:none;padding:0}[hidden]{display:none}', body: (p, side) => `<header>${menu('')}</header>${trail(p, side)}<main><h1>Page ${p}</h1><p>${'Words of the page. '.repeat(20)}</p></main>` });
if (s) {
  const record = (p) => JSON.parse(s.get(join('stardust/replica/gates/all-1440', p, 'actions/record.json'))); const of = (r, name) => r.controls.find((c) => c.text === name);
  await s.check('freeze: pages with another trail, or none, share their menus; the menu is used once', async () => {
    const r = await s.freeze(); assert.equal(r.code, 0, r.out); const all = ['home', 'cats', 'dogs'].map(record); assert.equal(new Set(all.map((x) => x.header.key)).size, 1); assert.equal(all.filter((x) => !x.header.same).length, 1);
    assert.deepEqual(all.map((x) => !!of(x, 'Menu').did).sort(), [false, false, true]);
  });
  await s.check('a trail with a button in it has menus of its own, and the button is used', () => { const x = record('folded'); assert.notEqual(x.header.key, record('cats').header.key); assert.equal(x.header.same, undefined); assert.ok(of(x, 'Menu').did && of(x, '…').did); });
  await s.check('ours passes; a link of the trail that leads elsewhere fails its page, and only that one', async () => {
    let r = await s.run(); assert.equal(r.code, 0, r.out); wrong = 'dogs'; s.put('content/dogs.html', '<main><div>dogs 2</div></main>'); r = await s.run('--again'); assert.equal(r.code === 0, false, r.out);
    const pass = (p) => s.file(p).widths[1440].pass; assert.equal(pass('dogs'), false); assert.match(r.out, /elsewhere/); assert.equal(pass('cats'), true); assert.equal(pass('home'), true);
  });
  await s.end();
}
