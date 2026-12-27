#!/usr/bin/env node
/**
 * check-once.mjs: another company's frames, from the freeze to the summary. A badge at the edge of the window that only the live page
 * has is a note; a visible frame whose address is new in every load passes; one that is missing fails. Real Chrome, local servers.
 * Run: node check-once-embed.test.mjs
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { siteFixture } from './lib/check-fixture.mjs';

const other = createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<!doctype html><body style="background:#f00">'); }); await new Promise((ok) => { other.listen(0, '127.0.0.1', ok); });
let n = 0; const frame = (key, more = '') => { n += 1; return `<iframe title="${key}" style="width:300px;height:200px;border:0;display:block" src="http://127.0.0.1:${other.address().port}/${key}?id=${key}-12345&cb=load-number-${n}${more}"></iframe>`; };
const badge = () => `<div style="position:fixed;bottom:14px;right:-230px;width:300px;height:60px;overflow:hidden">${frame('badge')}</div>`; let map = '';
const t = await siteFixture('check-once-embed', { slugs: ['contact', 'map'], width: '360,1024,1440', css: 'body{margin:0;font:16px/1.4 sans-serif}section{height:900px;padding:20px;box-sizing:border-box;background:#e8eef7}\n',
  body: (p, side) => `<main><section><p>The page called ${p}</p>${p === 'map' ? (side === 'live' ? frame('map') : map || frame('map')) : ''}</section></main>${p === 'contact' && side === 'live' ? badge() : ''}` });
if (!t) { other.close(); process.exit(0); }
t.put('blocks/text/text.js', ''); let r = await t.freeze(); assert.equal(r.code, 0, r.out); r = await t.run();
await t.check('a badge that only the live page has and a map with a new address in every load: both pages pass, the badge is a note', () => {
  assert.equal(r.code, 0, r.out); assert.match(t.file('contact').widths[1440].notes[0], /^not rebuilt: 127\.0\.0\.1:\d+\/badge, a badge/); assert.equal(t.file('map').widths[1440].notes, undefined);
  assert.equal(t.get('stardust/replica/gates/check/summary.md').match(/Note, fails nothing: contact/g).length, 1);
});
r = await t.run();
await t.check('the note stays when nothing is measured again', () => { assert.match(r.out, /\(0 page loads/, r.out); assert.equal(t.get('stardust/replica/gates/check/summary.md').match(/Note, fails nothing: contact/g).length, 1); });
map = '<div style="width:300px;height:200px;background:#8a7f96"></div>'; t.put('content/map.html', '<main><div>changed</div></main>'); r = await t.run();
await t.check('the map is gone and the picture is the same: that page fails, and says which', () => { assert.equal(r.code, 2, r.out); assert.match(t.file('map').widths[1440].reasons.join(), /embed: 127\.0\.0\.1:\d+\/map id=map-12345 is missing/); });
other.closeAllConnections(); other.close(); t.end();
