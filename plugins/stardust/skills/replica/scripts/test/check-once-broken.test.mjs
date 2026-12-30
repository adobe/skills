#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * capture-broken.mjs through check-once.mjs, with a real Chrome: a picture that is broken on the live page itself and works on ours. The files come from
 * another host and what is missing answers with a page: the browser hides such an answer from the script that drives it.
 *   node test/check-once-broken.test.mjs
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { brokenNotes, leaveArg, pictureAnswers } from '../capture-broken.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

assert.equal(leaveArg([{ x: 20, yA: 100, yB: 102, w: 320, h: 240 }]), '20:100:320:240@102'); assert.equal(leaveArg(null), ''); assert.deepEqual(brokenNotes(undefined, []), []);
const seven = brokenNotes([1, 2, 3, 4, 5, 6, 7].map((n) => ({ src: `https://a.example/${n}%.png?x`, why: 'answers 404', box: [0, 0, 9, 9] })), [], 360); assert.equal(seven.length, 1); assert.match(seven[0], /^360: for the owner: [^\n]*1%\.png, [^\n]*5%\.png and 2 more\. Nothing is left out/);

const svg = (c, h = 240) => `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="${h}"><rect width="320" height="${h}" fill="${c}"/><circle cx="160" cy="50" r="40" fill="#fff"/></svg>`; let asked = 0;
const files = createServer((q, a) => {
  const [code, type, text] = { '/fine.svg': [200, 'image/svg+xml', svg('#246')], '/low.svg': [200, 'image/svg+xml', svg('#246', 90)], '/red.svg': [200, 'image/svg+xml', svg('#c22')], '/page': [200, 'text/html', '<p>Hello</p>'], '/refused.svg': [403, 'text/html', '<p>No</p>'], '/busy.svg': [503, 'text/html', '<p>Later</p>'] }[q.url] || [404, 'text/html', '<p>Not here</p>'];
  if (q.url === '/once.svg' && (asked += 1) > 1) { a.writeHead(200, { 'content-type': 'image/svg+xml' }); a.end(svg('#246')); return; }
  a.writeHead(code, { 'content-type': type }); a.end(text);
});
await new Promise((ok) => { files.listen(0, '127.0.0.1', ok); }); const at = `http://localhost:${files.address().port}`;
const img = (f) => `<figure><a href="/more"><img src="${at}/${f}" alt="Our house"></a></figure>`;
const pages = { // [live, ours]
  gone: [img('gone.svg'), img('fine.svg')], nopicture: [img('page'), img('fine.svg')], low: [img('gone.svg'), img('low.svg')],
  both: [img('gone.svg'), img('gone.svg')], block: [img('gone.svg'), '<figure><div class="block"></div></figure>'],
  refused: [img('refused.svg'), img('fine.svg')], busy: [img('busy.svg'), img('fine.svg')], once: [img('once.svg'), img('fine.svg')],
  beside: [img('gone.svg') + img('fine.svg'), img('fine.svg') + img('red.svg')], words: [img('gone.svg').replace('</a>', '</a><p class="over">The house in May</p>'), img('fine.svg').replace('</a>', '</a><p class="over">The house in May</p>')],
};
{ // the answer of a picture may be told before the picture is asked for, and one that redirects has the last answer at each of its addresses
  const on = {}; const page = { context: () => ({ newCDPSession: async () => ({ send: async () => {}, on: (k, f) => { on[k.split('.')[1]] = f; } }) }) }; const got = await pictureAnswers(page); const ask = (requestId, url) => on.requestWillBeSent({ type: 'Image', requestId, request: { url } }); const say = (requestId, statusCode) => on.responseReceivedExtraInfo({ requestId, statusCode, headers: { 'Content-Type': 'text/html' } });
  ask(1, 'a'); say(1, 404); say(2, 410); ask(2, 'b'); ask(3, 'c'); say(3, 302); ask(3, 'd'); say(3, 404); assert.deepEqual([...got].map(([u, x]) => [u, x.status]), [['a', 404], ['b', 410], ['c', 404], ['d', 404]]);
}
const t = await siteFixture('check-once-broken', { slugs: Object.keys(pages), css: 'body{margin:0;font:16px/24px sans-serif;color:#222}main{padding:20px}figure{margin:0 0 20px;height:240px;position:relative}img{max-width:100%;vertical-align:top}.block{height:240px;background:#246}.over{position:absolute;left:0;top:100px;margin:0}\n',
  body: (p, side) => `<main><h1>Page ${p}</h1>${pages[p][side === 'live' ? 0 : 1]}${Array.from({ length: 12 }, (_, i) => `<p>Line ${i} of ${p}</p>`).join('')}</main>` });
if (!t) process.exit(0);
let r = await t.freeze(); assert.equal(r.code, 0, r.out); const G = 'stardust/replica/gates/all-360'; const base = (p) => JSON.parse(t.get(`${G}/${p}/baseline.json`)); const why = (p) => `${t.record(p).reasons.join('\n')}\n${r.out}`;
await t.check('the live record has the file, its answer and its place: the box around the picture, not the line of its alt text; only a page with one is loaded twice', () => {
  const { broken } = base('gone'); assert.equal(broken.length, 1, r.out); assert.equal(broken[0].src, `${at}/gone.svg`); assert.equal(broken[0].why, 'answers 404'); assert.deepEqual(broken[0].box.slice(2), [320, 240], JSON.stringify(broken));
  assert.equal(base('nopicture').broken[0].why, 'answers with text/html that is no picture'); for (const p of ['refused', 'busy', 'once']) assert.deepEqual(base(p).broken, [], p); assert.equal(asked, 2, 'once: the second look disagrees');
  assert.equal(base('words').broken.length, 1); assert.equal(t.loads.live, Object.keys(pages).length + 8);
});
r = await t.run();
await t.check('ours shows the picture: it passes, the total is the whole page, and the owner is told which file is missing', () => {
  for (const p of ['gone', 'nopicture', 'low']) assert.equal(t.record(p).pass, true, `${p}: ${why(p)}`);
  assert.match(r.out + t.get('stardust/replica/gates/check/summary.md'), /gone: for the owner: broken on the live page itself \(answers 404\): gone\.svg\. Ours shows it, its place is left out of the comparison\. Nothing to repair/);
  assert.match(t.get('stardust/replica/gates/check/summary.md'), /low: 360: for the owner: [^\n]*only the 38 % of it that ours covers/);
});
await t.check('refused, busy or broken only once: a fault of the capture, it fails as ever', () => { for (const p of ['refused', 'busy', 'once']) { assert.equal(t.record(p).pass, false, p); assert.equal(t.record(p).pixelPass, false, p); } });
await t.check('ours is broken too: nothing is left out; another thing of ours there, or a wrong picture beside it: it fails', () => {
  assert.equal(t.record('both').pass, true, why('both')); assert.match(t.get('stardust/replica/gates/check/summary.md'), /both: 360: for the owner: [^\n]*Nothing is left out of the comparison: ours shows no loaded picture in its place/);
  for (const p of ['block', 'beside']) { assert.equal(t.record(p).pass, false, p); assert.equal(t.record(p).pixelPass, false, p); }
});
await t.check('words lie over its place: nothing is left out', () => { assert.equal(t.record('words').pass, false, why('words')); });
files.close(); t.end();
