#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/**
 * A service that refuses our address: a page without a link to the service's own page of that content, in that place, fails (dynamics-check --require-operated).
 * Pure: which answers are a refusal, which links lead there. Then the real command in a real browser, against a service that gives its films only to the
 * source's page and answers everybody else 200 with an error.   node test/service-link.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentsOf, errorAnswer, idsIn, judgeLink, leadsThere, publicPage } from '../service-link.mjs';

process.env.STARDUST_DIRECT = '1'; // own-job.mjs
let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 1400)}`); } };
const film = 'https://www.youtube.com/embed/aqz-KE-bpKQ';

check('only an object with an error and no content is a refusal', () => {
  for (const x of ['{"error":true,"iframe":true}', '{"error":"not allowed here","code":7}', 'window["films-/a1b2c3.jsonp"] = {"error":true};', 'cb({"error":{"why":"domain"}})']) assert.ok(errorAnswer(x), x);
  for (const x of ['{"error":true,"media":{"id":1}}', '{"error":"one of two failed","items":[1]}', '{"title":"How to read an error"}', '[{"error":true}]', '{"error":false}', '{"error":null,"a":1}', '<p>error</p>', 'var error = true;', 'function f() { return {"error":true}; }', '', '"error"']) assert.equal(errorAnswer(x), null, x);
});
check('the content is named by the id in its address', () => {
  assert.deepEqual(idsIn(film), ['aqz-KE-bpKQ']); assert.deepEqual(idsIn('https://f.test/embed/medias/a1b2c3d4e5.json'), ['a1b2c3d4e5']); assert.deepEqual(idsIn('https://p.test/video/76979871'), ['76979871']); assert.deepEqual(idsIn('https://f.test/locations.json'), []);
  assert.equal(publicPage('https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?rel=0'), 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'); assert.equal(publicPage('https://f.test/embed/a1b2c3'), null);
});
check('a link leads there with the same id; the home page only where the content has no id and the run names it', () => {
  for (const h of ['https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'https://youtu.be/aqz-KE-bpKQ']) assert.ok(leadsThere(h, { address: film }), h);
  for (const h of ['https://www.youtube.com/', 'https://www.youtube.com/watch?v=another1one', 'https://other.test/aqz-KE-bpKQ', '/films']) assert.ok(!leadsThere(h, { address: film, page: 'https://www.youtube.com/' }), h);
  const list = 'https://finder.test/locations.json'; assert.ok(!leadsThere('https://finder.test/', { address: list })); assert.ok(leadsThere('https://finder.test', { address: list, page: 'https://finder.test/' })); assert.ok(!leadsThere(list, { address: list, page: list }), 'data is no page');
  assert.ok(!leadsThere('https://f.test/', { address: 'https://f.test/embed/a1b2c3', page: 'https://f.test/' }));
});
check('nobody can say that a film has no public page where the service has one for each', () => {
  const x = { host: 'www.youtube.com', page: '/a', address: film, shown: { 360: { place: 'div.video', link: null } } }; const r = judgeLink({ ...x, named: null }); assert.equal(r.pass, false); assert.match(r.detail, /Enough: a link with words to https:\/\/www\.youtube\.com\/watch\?v=aqz-KE-bpKQ/);
  const none = { ...x, address: 'https://f.test/a1b2c3', named: null }; assert.equal(judgeLink({ ...none, why: 'looked at its site map' }).pass, true); for (const why of [undefined, ' ']) { const n = judgeLink({ ...none, why }); assert.equal(n.pass, false); assert.match(n.detail, /`noPage` is missing/); } assert.equal(judgeLink({ ...x, address: 'https://f.test/a1b2c3', named: undefined }).pass, false);
});
check('one row for each content, not for each request', () => {
  const f = { id: 'f' }; const o = { host: 'f.test' }; const of = (url) => ({ f, o, page: '/a', url, base: '' });
  assert.deepEqual(contentsOf([of('https://f.test/player'), of('https://f.test/medias/a1b2c3.json'), of('https://f.test/medias/a1b2c3.json'), of('https://f.test/medias/d4e5f6.json')]).map((x) => x.address), ['https://f.test/medias/a1b2c3.json', 'https://f.test/medias/d4e5f6.json']); assert.equal(contentsOf([of('https://f.test/x'), of('https://f.test/y')]).length, 1);
  const by = contentsOf([{ ...of('https://f.test/medias/a1b2c3.json'), f: { id: 'mine' }, own: true }, of('https://f.test/medias/a1b2c3.json')]); assert.deepEqual(by.map((x) => x.f.id), ['mine'], 'the feature that uses it');
});

try { createRequire(import.meta.url).resolve('playwright/package.json'); } catch { console.log('skip  the command (playwright not importable from the scripts dir)'); process.exit(failed ? 1 : 0); }
const servers = []; const host = (answer) => new Promise((ok) => { const s = createServer(answer); servers.push(s); s.listen(0, () => ok(`http://127.0.0.1:${s.address().port}`)); });
const send = (r, type, body) => { r.writeHead(200, { 'content-type': type, 'access-control-allow-origin': '*' }); r.end(body); };
let source = null; const good = '{"media":{"name":"A film"}}';
const films = await host((q, r) => send(r, 'application/json', q.headers.origin === source ? good : '{"error":true}'));
const gone = await host((q, r) => send(r, 'application/json', '{"error":true}')); const words = await host((q, r) => send(r, 'application/json', '{"title":"An error in the kitchen","items":["error"]}'));
const block = (id, inside = '', from = films) => `<div class="section"><div class="video block"><div class="film_${id}">still picture</div>${inside}</div></div><script>fetch('${from}/medias/${id}.json').then((x) => x.json()).then((a) => { document.querySelector('.film_${id}').textContent = a.media ? a.media.name : 'still picture'; });</script>`;
const link = (id, style = '') => `<a href="${films}/watch/${id}" style="${style}">See the film at the service</a>`; const button = '<button>open</button><p class="w">closed</p><script>document.querySelector("button").onclick = () => { document.querySelector(".w").textContent = "open"; };</script>';
const pages = { '/bare': block('bare01'), '/linked': block('link02', link('link02')), '/elsewhere': `${block('else03')}<div class="section">${link('else03')}</div>`, '/home': block('home04', `<a href="${films}/">The service</a>`), '/narrow': `<style>@media (max-width: 600px) { .video a { display: none } }</style>${block('narr05', link('narr05'))}`,
  '/none': block('none06'), '/gone': block('gone00', '', gone), '/words': block('words7', '', words) };
const serve = (q, r) => { if (pages[q.url]) send(r, 'text/html', `<!doctype html><title>x</title><main>${button}${pages[q.url]}</main>`); else { r.writeHead(404); r.end(); } };
const seen = []; source = await host((q, r) => { seen.push(q.url); serve(q, r); }); const preview = await host(serve); const live = await host(serve);
const feature = (id) => ({ id, feature: id, class: 'M', status: 'done', updates: { source: 'nobody', here: 'nobody' }, checks: [{ type: 'click-changes', path: `/${id}`, trigger: 'button', watch: '.w' }], outside: [{ host: new URL({ gone, words }[id] || films).host, kind: 'embedded', owner: 'allow the new address', ...(id === 'none' ? { page: null, noPage: 'films are only shown inside pages' } : {}) }] });
const cwd = mkdtempSync(join(tmpdir(), 'service-link-')); mkdirSync(join(cwd, 'stardust/dynamics'), { recursive: true }); mkdirSync(join(cwd, 'stardust/current/pages'), { recursive: true });
writeFileSync(join(cwd, 'stardust/state.json'), JSON.stringify({ site: { originUrl: `${source}/` }, pages: Object.keys(pages).map((p) => ({ slug: p.slice(1), url: source + p })) }));
writeFileSync(join(cwd, 'stardust/dynamics/parity.json'), JSON.stringify({ features: Object.keys(pages).map((p) => feature(p.slice(1))) }));
const out = await new Promise((ok) => { const p = spawn(process.execPath, [fileURLToPath(new URL('../dynamics-check.mjs', import.meta.url)), '--origin', preview, '--live', live, '--require-operated'], { cwd }); let err = ''; p.stderr.on('data', (d) => { err += d; }); p.on('close', (code) => ok({ code, err })); });
const { results } = JSON.parse(readFileSync(join(cwd, 'stardust/qa/dynamics-report.json'), 'utf8')); const of = (id, type) => results.filter((x) => x.id === id && x.type === type); const one = (id) => { const l = of(id, 'service-link'); assert.equal(l.length, 1, `${id}: ${JSON.stringify(l)}\n${out.err}`); return l[0]; };
check('an answer 200 of only an error, while the source\'s page gets the film, is a refusal and the owner\'s', () => { const [r] = of('bare', 'outside'); assert.equal(r.owner, true, r.detail); assert.match(r.detail, /answers 200 with only an error, \{"error":true\}, and gives the source's page the content/); });
check('no link there: the page fails, says what is missing and what is enough', () => { const r = one('bare'); assert.equal(r.pass, false); assert.ok(!r.owner); assert.match(r.detail, /^\/bare: .* refuses our address .*visitors get nothing there \(div\.video\)\. Missing at .*1440.* px: a visible link in that place/); assert.match(r.detail, /Enough: one link with words/); assert.equal(out.code, 1); });
check('a link in that place to that film passes', () => { const r = one('linked'); assert.equal(r.pass, true, r.detail); assert.match(r.detail, /"See the film at the service" \(not opened by the check/); });
check('a link elsewhere on the page, to the home page, or hidden at one width does not', () => { for (const id of ['elsewhere', 'home', 'narrow']) assert.equal(one(id).pass, false, id); assert.match(one('narrow').detail, /Missing at 360 px/); });
check('no public page: named for the owner, no failure', () => { const r = one('none'); assert.equal(r.pass, true, r.detail); assert.match(r.detail, /no public page of this content, says the run \(films are only shown inside pages\)/); });
check('an error the source\'s page gets too, and one that is only a word, are no refusal', () => {
  for (const id of ['gone', 'words']) { assert.equal(of(id, 'service-link').length, 0, id); const [r] = of(id, 'outside'); assert.equal(r.pass, true, r.detail); assert.ok(!r.owner); }
  assert.match(of('gone', 'outside')[0].detail, /LOOK: .*answers only \{"error":true\}, to the source's page too/); assert.doesNotMatch(of('words', 'outside')[0].detail, /LOOK/);
});
check('the source\'s page is loaded once, and only where such an answer came', () => { assert.equal(seen.filter((u) => u === '/bare').length, 1, seen.join(' ')); assert.ok(!seen.includes('/words'), seen.join(' ')); });
for (const s of servers) { s.closeAllConnections(); s.close(); } rmSync(cwd, { recursive: true, force: true }); console.log(failed ? `\nservice-link: ${failed} check(s) failed` : '\nservice-link: all checks passed'); process.exit(failed ? 1 : 0);
