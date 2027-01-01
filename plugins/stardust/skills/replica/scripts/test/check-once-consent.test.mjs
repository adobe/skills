#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * Our own cookie banner in check-once.mjs, on an address that counts as a live host (this machine's own on its network), with a real Chrome:
 * the uses of the actions accept it on every page, a press in vain is named, and none waits for another one's turn to write the browser's state (one per host every 5 s).
 *   node test/check-once-consent.test.mjs
 */
import assert from 'node:assert/strict';
import { networkInterfaces } from 'node:os';
import { isLiveHttpUrl } from '../../../stardust/scripts/live-session.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

const at = Object.values(networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal);
if (!at) { console.log('skip  check-once-consent (this machine has no address on a network)'); process.exit(0); }
const slugs = ['index', 'blog', 'shop', 'team'];
// team has an "Accept" of its own and no banner: pressed first, it would leave the banner in the live picture, and ours, where another page's answer is stored, has none
const JS = `if (!localStorage.getItem('answer') && location.pathname !== '/team') { const d = document.createElement('div'); d.id = 'cookies'; d.innerHTML = '<button>Accept</button>'; document.body.append(d);
d.firstChild.addEventListener('click', () => { localStorage.setItem('answer', 'yes'); d.remove(); }); }
const m = document.querySelector('main button'); m.addEventListener('click', () => { m.nextElementSibling.hidden = !m.nextElementSibling.hidden; });\n`;
const f = await siteFixture('check-once-consent', { slugs, width: 1440, buildHost: at.address, code: { 'scripts/scripts.js': JS }, css: 'body{margin:0;font:16px/24px sans-serif} #cookies{position:fixed;bottom:0;left:0;right:0;height:80px;background:#fd0}',
  body: (p) => `<header><a href="#">Top</a></header><main><h1>Page ${p}</h1><button>Opening hours</button><p hidden>From nine to five.</p>${p === 'team' ? '<button>Accept</button>' : ''}<div style="height:900px;background:#cde"></div></main><script src="/scripts/scripts.js"></script>` });
if (!f) process.exit(0);
const { check } = f; const frozen = await f.freeze(); const r = await f.run(); const uses = f.steps('actions');
await check('every page passes, its actions used behind the banner', () => { assert.equal(frozen.code, 0, frozen.out); assert.equal(r.code, 0, r.out); assert.equal(uses.length, slugs.length, r.out); assert.ok(uses.every((x) => x.uses > 0), JSON.stringify(uses)); });
await check('freeze names a button that the cookie step pressed and that did not go away', () => assert.match(frozen.out, /freeze team 1440: cookie step: pressed "Accept" and it did not go away/));
await check('no use waits for another one', () => {
  assert.ok(isLiveHttpUrl(f.page), 'the address does not count as live');
  // blog and shop are opened beside each other: a use that waits for its turn ends 5 s after the other one. It waits before its own time starts, so `took` does not show it
  const [x, y] = ['blog', 'shop'].map((slug) => Date.parse(uses.find((u) => u.slug === slug).at)); assert.ok(Math.abs(x - y) < 4000, `${Math.abs(x - y)} ms apart`);
});
f.end();
