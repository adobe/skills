#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/**
 * A film whose player takes this machine for a robot (dynamics-check's video-plays): the real command in a real browser, with our pages, the source's
 * and the player on three local servers. Refused on both = a person looks once; refused here only, or not found on the source = still failed; played
 * before with the same code = passed.   node test/dynamics-film-refused.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { filmsOf, personPart } from '../dynamics-check.mjs';
import { playerOf, refusalIn } from '../refusal.mjs';

let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 1500)}`); } };
check('the words of a refusal; a broken film or a word about bots is none', () => {
  assert.equal(refusalIn('Skyline\nSign in to confirm you’re not a bot\nThis helps protect our community.'), 'Sign in to confirm you’re not a bot'); assert.ok(refusalIn('Our systems have detected unusual traffic from your network')); assert.ok(refusalIn("Verify you're human"));
  for (const t of ['Video unavailable', 'How we built a bot in a week', '', null]) assert.equal(refusalIn(t), null, String(t));
});
check('one player: its other names and its settings are no difference, another film is', () => {
  const a = playerOf('https://www.youtube-nocookie.com/embed/abc?rel=0'); assert.equal(a, playerOf('//youtube.com/embed/abc/?autoplay=1', 'https://x.test/')); assert.notEqual(a, playerOf('https://www.youtube.com/embed/abd')); assert.equal(playerOf('about:blank'), null);
});
check('a film that played stays passed for the same code and host only; the report names what a person has to open', () => {
  const report = { _provenance: { code: 'c1', origin: 'https://a.test' }, results: [{ pass: true, film: 'k', played: 't1' }, { pass: false, film: 'l', played: 't1' }] };
  assert.deepEqual([...filmsOf({ report, code: 'c1', origin: 'https://a.test' }).played].map(([k, v]) => [k, v.at]), [['k', 't1']]); assert.equal(filmsOf({ report, code: 'c2', origin: 'https://a.test' }).played.size, 0); assert.equal(filmsOf({ report, code: 'c1', origin: 'https://b.test' }).played.size, 0);
  assert.deepEqual(personPart([{ pass: true }]), []); assert.match(personPart([{ feature: 'film', pass: false, person: true, detail: 'open /a' }]).join('\n'), /A person has to look once[\s\S]*film\*\*: open \/a/);
});
const need = createRequire(import.meta.url); try { need.resolve('playwright'); } catch { console.log('skip  the command (playwright not importable from the scripts dir)'); process.exit(failed ? 1 : 0); }

const serve = (answer) => new Promise((ok) => { const s = createServer(answer); s.listen(0, '127.0.0.1', () => ok({ s, port: s.address().port })); }); const html = (r, t) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(`<!doctype html><title>t</title>${t}`); };
const loads = {}; let round = 1; const ports = {};
const PLAYS = "<script>const v = document.createElement('video'); Object.defineProperty(v, 'paused', { value: false }); Object.defineProperty(v, 'currentTime', { get: () => performance.now() / 1000 }); document.body.append(v); fetch('/playback');</script>";
const player = await serve((q, r) => {
  const film = q.url.split('/').pop().split('?')[0]; if (film === 'playback') { r.end('x'); return; } const here = String(q.headers.referer).includes(`:${ports.ours}`); loads[`${film} ${here ? 'here' : 'source'} ${round}`] = (loads[`${film} ${here ? 'here' : 'source'} ${round}`] || 0) + 1;
  html(r, (film === 'onlyhere' && !here) || (['before', 'inblock', 'swapped'].includes(film) && round === 1) ? `<body>${PLAYS}` : '<body><p>Sign in to confirm you’re not a bot</p>');
});
const embed = (film) => `<iframe width="640" height="360" src="http://localhost:${player.port}/embed/${film}"></iframe>`;
const FILMS = ['both', 'onlyhere', 'hidden', 'opened', 'before', 'inblock', 'swapped', 'basket'];
const ours = await serve((q, r) => { const film = q.url.slice(1); const e = embed(film === 'swapped' && round > 1 ? 'another' : film); html(r, ['inblock', 'swapped'].includes(film) ? `<div class="video" data-block-name="video">${e}</div>` : e); }); ports.ours = ours.port;
const source = await serve((q, r) => { const film = q.url.slice(1).replace('.html', ''); html(r, film === 'basket' ? '<button id="buy">Add to basket</button>' : ['hidden', 'opened'].includes(film) ? `<button id="cookies">No</button><button id="film">Film</button><script>let ok; cookies.onclick = () => { ok = 1; }; film.onclick = () => { if (ok) document.body.insertAdjacentHTML('beforeend', '${embed(film)}'); };</script>` : embed(film)); });
const cwd = mkdtempSync(join(tmpdir(), 'film-refused-')); mkdirSync(join(cwd, 'stardust/dynamics'), { recursive: true }); for (const d of ['blocks/video', 'blocks/modal', 'styles', 'scripts']) mkdirSync(join(cwd, d), { recursive: true });
writeFileSync(join(cwd, 'blocks/a.js'), '1'); writeFileSync(join(cwd, 'blocks/video/video.js'), "import open from '../modal/modal.js';"); writeFileSync(join(cwd, 'blocks/modal/modal.js'), '1');
writeFileSync(join(cwd, 'stardust/state.json'), JSON.stringify({ site: { originUrl: `http://127.0.0.1:${source.port}` }, pages: FILMS.map((f) => ({ slug: f, url: `http://127.0.0.1:${source.port}/${f}.html` })) }));
writeFileSync(join(cwd, 'stardust/dynamics/parity.json'), JSON.stringify({ features: FILMS.map((f) => ({ id: f, feature: f, class: 'media', status: 'done', checks: [{ type: 'video-plays', path: `/${f}`, iframeSelector: 'iframe', playbackHost: 'localhost', ...(f === 'opened' && { sourceTrigger: ['#cookies', '#film'] }), ...(f === 'basket' && { sourceTrigger: '#buy' }) }] })) }));
const command = () => new Promise((ok) => { const p = spawn(process.execPath, [fileURLToPath(new URL('../dynamics-check.mjs', import.meta.url)), '--origin', `http://127.0.0.1:${ours.port}`], { cwd }); let out = ''; p.stderr.on('data', (d) => { out += d; }); p.on('close', (code) => { const f = join(cwd, 'stardust/qa/dynamics-report.json'); let rows = {}; try { rows = Object.fromEntries(JSON.parse(readFileSync(f, 'utf8')).results.map((r) => [r.id, r])); } catch { /* shown by the first check */ } ok({ code, out, rows }); }); });
try {
  const a = await command();
  check('refused here and on the source: a person looks once, and nothing tries again', () => { assert.ok(a.rows.both, a.out); assert.equal(a.rows.both.pass, false); assert.equal(a.rows.both.person, true, a.rows.both.detail); assert.match(a.rows.both.detail, /on the source's page too.*Open \/both .*press play once/); assert.equal(loads['both here 1'], 1); assert.match(a.out, /LOOK ONCE both/); });
  check('refused here only: tried once more, then failed', () => { assert.ok(!a.rows.onlyhere.person); assert.ok(a.rows.onlyhere.onlyHere); assert.equal(a.rows.onlyhere.pass, false); assert.match(a.rows.onlyhere.detail, /twice, and plays on the source's page/); assert.equal(loads['onlyhere here 1'], 2); });
  check('the player is not on the source\'s page as it loads: failed, until sourceTrigger says how to get there', () => { assert.ok(!a.rows.hidden.person); assert.match(a.rows.hidden.detail, /name what opens it there in sourceTrigger/); assert.equal(a.rows.opened.person, true, a.rows.opened.detail); });
  check('what would change something is not pressed on the source, and the row says why', () => { assert.ok(!a.rows.basket.person); assert.match(a.rows.basket.detail, /#buy is not pressed on .*: "Add to basket" would change something/); });
  check('a film that plays passes, and the failed ones fail the command', () => { assert.equal(a.rows.before.pass, true, a.rows.before.detail); assert.equal(a.code, 1); });
  const parity = join(cwd, 'stardust/dynamics/parity.json'); writeFileSync(parity, JSON.stringify({ features: JSON.parse(readFileSync(parity, 'utf8')).features.filter((f) => ['before', 'inblock', 'swapped'].includes(f.id)) }));
  round = 2; const b = await command();
  check('refused after it had played with the same code: still passed, and says when', () => { assert.equal(b.rows.before.pass, true, b.rows.before.detail); assert.match(b.rows.before.detail, /^played at \d{4}-.* with the same documents and code; now localhost/); assert.equal(b.rows.before.played, a.rows.before.played); });
  round = 3; writeFileSync(join(cwd, 'blocks/a.js'), '2'); writeFileSync(join(cwd, 'styles/styles.css'), 'a{}'); const c = await command();
  check('changed elsewhere only: the film of an unchanged block stays passed; another film in that block does not', () => { assert.equal(c.rows.inblock.pass, true, c.rows.inblock.detail); assert.match(c.rows.inblock.detail, /same film, player and block \(video\): what changed since is elsewhere; now/); assert.equal(c.rows.inblock.played, a.rows.inblock.played); assert.equal(c.rows.swapped.pass, false, c.rows.swapped.detail); });
  check('other code: looked at anew; that is no failure', () => { assert.equal(c.rows.before.person, true, c.rows.before.detail); assert.ok(!/FAIL before/.test(c.out), c.out); });
  writeFileSync(join(cwd, 'blocks/modal/modal.js'), '2'); const d = await command();
  check('a block that the film\'s block uses changed: looked at anew', () => { assert.equal(d.rows.inblock.person, true, d.rows.inblock.detail); });
} finally { for (const x of [player, ours, source]) { x.s.closeAllConnections(); x.s.close(); } rmSync(cwd, { recursive: true, force: true }); }
console.log(failed ? `\ndynamics-film-refused: ${failed} check(s) failed` : '\ndynamics-film-refused: all checks passed'); process.exit(failed ? 1 : 0);
