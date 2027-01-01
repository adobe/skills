#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline, no-await-in-loop */
/** The closing command: which word a run may end with. A made-up site, a small server for the live page's files, real pictures, no browser.   node test/close-run.test.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { answer, brokenPictures, closeRun, explain, featuresLeft, filesRefused, fontsLine, placesOfService, refusedFilms, visitsLine } from '../close-run.mjs';
import { buildDigest } from '../../../dynamics/scripts/lib.mjs';

let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${String(e.message).slice(0, 1200)}`); } };
/** [tag, attrs, box, shows, ...children] → a frozen look */
const look = (tree) => { const rows = []; const nodes = {}; const walk = ([tag, attrs, box, shows, ...kids]) => { const i = rows.push(['', ...box]) - 1; nodes[i] = shows || {}; return [tag, attrs, i, ...kids.map(walk)]; }; const dom = walk(tree); return { dom, nodes, elements: { cols: ['sel', 'x', 'y', 'w', 'h'], rows } }; };
const picture = (attrs, box, shows = { nat: '0x0' }) => ['img', attrs, box, shows];

await check('the four words: one line nothing explains is enough for open', () => {
  assert.equal(answer({}), 'done'); assert.equal(answer({ owner: [1] }), 'owner_needed'); assert.equal(answer({ owner: [1], blind: [1] }), 'check_cannot_see'); assert.equal(answer({ open: [1], owner: [1], blind: [1] }), 'open');
});
await check('a broken picture has the room kept for it, not the text beside it; one that loads or waits is none', () => {
  const l = look(['body', {}, [0, 0, 400, 900], {}, ['div', {}, [20, 100, 320, 240], {}, picture({ src: '/a.png', alt: 'A' }, [20, 100, 320, 30])], picture({ src: '/b.png' }, [20, 500, 320, 200], { nat: '640x400' }), picture({ src: '/c.png' }, [20, 720, 320, 100], {}), ['p', {}, [20, 860, 320, 20], { own: 'text' }]]);
  const b = brokenPictures(l, '<picture><source srcset="/a-480.webp 480w, /a-900.webp 900w"><img alt="A" src="https://x.test/a.png"></picture><img src="/b.png">', 'https://x.test/page');
  assert.equal(b.length, 1); assert.deepEqual(b[0].place, { x: 20, y: 100, w: 320, h: 240 }); assert.ok(b[0].files.includes('https://x.test/a-480.webp') && !b[0].files.some((f) => f.includes('/b')));
});
await check('a service\'s place is the innermost element that names its address or id', () => {
  const l = look(['body', { 'data-list': 'film ab12cd34ef' }, [0, 0, 400, 900], {}, ['div', { class: 'film_ab12cd34ef' }, [10, 200, 300, 150], {}, ['b', {}, [10, 200, 300, 20], {}]], ['p', {}, [0, 400, 400, 20], {}]]);
  assert.deepEqual(placesOfService(l, 'https://films.test/embed/ab12cd34ef'), [{ x: 10, y: 200, w: 300, h: 150 }]); assert.deepEqual(placesOfService(l, 'https://films.test/'), []);
});
await check('a silent film is the owner\'s when its own file was refused, not when the service\'s player was: then its file is still to be taken', () => {
  const films = [{ src: 'https://cdn.films.test/v/clip.mp4?x=1', area: [0, 0, 10, 10] }, { src: 'https://cdn.films.test/v/other.mp4' }];
  assert.deepEqual(refusedFilms(films, 'https://cdn.films.test/v/clip.mp4'), [{ name: 'clip.mp4', place: { x: 0, y: 0, w: 10, h: 10 } }]); assert.deepEqual(refusedFilms(films, 'https://films.test/embed/ab12'), []); assert.deepEqual(refusedFilms(undefined, 'https://films.test/'), []);
});
await check('an embed, a film and the pictures of a refused service are explained; anything else beside them stays open', () => {
  const c = { kind: 'refused', address: 'https://films.test/embed/ab12', places: [{ x: 0, y: 0, w: 1, h: 1 }], films: ['clip.mp4'] }; const r = (reasons, content = []) => ({ reasons, content });
  const embed = { kind: 'embed', text: 'films.test/embed/ab12 is not on the live page' }; const film = { kind: 'film', text: "clip.mp4 does not play here: put its file into the site's own media, not into the service's player" }; const spot = 'nothing where the live page shows something at x 1, y 2 (8×8 px)';
  const of = (x, same = true) => explain(x, [c], () => same).open;
  assert.deepEqual(of(r([`embed: ${embed.text}`, `film: ${film.text}`, spot, 'pixel aligned 1.4% (unaligned 2%) > 1%'], [embed, film])), []);
  assert.equal(of(r([spot]), false).length, 1, 'it differs elsewhere too'); assert.equal(of(r([spot]), 'no pictures').length, 2); assert.deepEqual(of(r(['missing text 1: "Contact"', spot])), ['missing text 1: "Contact"']);
  const two = { kind: 'embed', text: 'maps.test/x is missing' }; assert.equal(of(r([`embed: ${two.text}`], [two])).length, 1, 'another service'); const cut = { kind: 'film', text: 'clip.mp4 has another place or size' }; assert.equal(of(r([`film: ${cut.text}`], [cut])).length, 1);
  assert.equal(explain(r([spot]), [], () => true).open.length, 1, 'no cause, no look at the pictures');
});
await check('a feature: refused is the owner\'s, a check that cannot see it needs a test that passes, the rest is open', () => {
  const row = (more) => ({ feature: 'finder', id: 'f', type: 'new-entry', detail: 'not shown', pass: false, ...more }); const blind = [{ id: 'f', cannotSee: { test: 'proof.mjs', why: 'a closed shadow root' } }];
  assert.equal(featuresLeft([row()], [{ id: 'f' }], () => true).open.length, 1); assert.equal(featuresLeft([row()], blind, () => true).blind.length, 1); assert.match(featuresLeft([row()], blind, () => 'exit 1').open[0], /does not prove it: exit 1/);
  assert.equal(featuresLeft([row()], [{ id: 'f', cannotSee: { why: 'x' } }], () => true).open.length, 1); assert.equal(featuresLeft([row({ owner: true, type: 'outside', allow: 'allow us' })], [{ id: 'f' }], () => true).owner[0].todo, 'allow us');
  assert.match(featuresLeft([row({ owner: true, type: 'outside', detail: 'refused', allow: 'allow us' }), row({ owner: true })], [{ id: 'f' }], () => true).owner[0].text, /finder: refused\. Failed with it, .*new-entry: not shown/);
});

const need = createRequire(import.meta.url); try { need.resolve('pngjs'); need.resolve('pixelmatch'); } catch { console.log('skip  the command (pngjs or pixelmatch not importable from the scripts dir)'); process.exit(failed ? 1 : 0); }
const { PNG } = need('pngjs'); const home = process.cwd(); const cwd = mkdtempSync(join(tmpdir(), 'closing-')); process.chdir(cwd); const asked = [];
const server = createServer((q, r) => { asked.push(q.url); r.statusCode = /gone|once/.test(q.url) && !(q.url.includes('once') && asked.filter((u) => u === q.url).length > 1) ? 404 : 200; r.end(); }); await new Promise((k) => { server.listen(0, '127.0.0.1', k); }); const site = `http://127.0.0.1:${server.address().port}`;
const put = (f, x) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, typeof x === 'string' || Buffer.isBuffer(x) ? x : JSON.stringify(x)); };
const draw = (...boxes) => { const p = new PNG({ width: 360, height: 600 }); p.data.fill(255); for (const [x, y, w, h] of boxes) for (let j = y; j < y + h; j += 1) for (let i = x; i < x + w; i += 1) { const k = (j * 360 + i) * 4; p.data[k] = (i * 7 + j * 3) % 200; p.data[k + 1] = 40; p.data[k + 2] = 90; } return PNG.sync.write(p); };
const PLACE = [20, 100, 320, 200]; const ELSEWHERE = [20, 420, 80, 60]; const SPOT = 'something the live page does not show at x 24, y 104 (300×180 px)';
/** One page with a broken picture on the live side, at the widths given; `more` = drawn on our side beside it. */
const page = (slug, file, widths) => {
  put(`stardust/current/pages/${slug}.html`, `<img src="${site}/${file}">`);
  for (const [w, more] of Object.entries(widths)) { const d = `stardust/replica/gates/all-${w}/${slug}`; put(`${d}/live-snapshot.json`, look(['body', {}, [0, 0, 360, 600], {}, ['div', {}, PLACE, {}, picture({ src: `${site}/${file}` }, [20, 100, 320, 20])], ['p', {}, [20, 400, 300, 10], { own: 'text' }]])); put(`${d}/pixel.json`, { masks: [] }); put(`${d}/origin.png`, draw()); put(`${d}/eds.png`, draw(PLACE, ...more)); }
  return { slug, path: `/${slug}`, url: `${site}/${slug}`, pass: false, widths: { 2560: { pass: true, reasons: [] }, ...Object.fromEntries(Object.keys(widths).map((w) => [w, { pass: false, reasons: [SPOT], content: [], look: 'l', doc: 'd' }])) } };
};
const stub = (name, body) => { put(name, `import { mkdirSync, writeFileSync } from 'node:fs'; ${body}`); return join(cwd, name); };
const tools = { delivery: stub('t/delivery.mjs', "mkdirSync('stardust/rollout', { recursive: true }); writeFileSync('stardust/rollout/left.json', JSON.stringify({ verified: 1, pages: 2, left: process.env.LEFT ? process.env.LEFT.split('|') : [], notes: [] }));"), blocks: stub('t/blocks.mjs', ''), features: stub('t/features.mjs', "throw new Error('it was not to run');") };
const replayed = stub('t/replayed.mjs', `import { buildDigest } from ${JSON.stringify(new URL('../../../dynamics/scripts/lib.mjs', import.meta.url).href)}; writeFileSync('stardust/qa/dynamics-report.json', JSON.stringify({ _provenance: { operated: true, build: buildDigest() }, results: [{ feature: 'menu', id: 'menu', type: 'click-changes', pass: false, detail: 'new' }] })); process.exitCode = 1;`);
const live = 'https://main--x--y.aem.live'; const said = []; const log = console.log; const run = async (rows, results, t = tools, more = []) => {
  put('stardust/dynamics/parity.json', { features: [{ id: 'menu', feature: 'menu' }, { id: 'finder', feature: 'finder', cannotSee: { test: 'proof.mjs', why: 'a closed shadow root' } }, ...more] }); put('stardust/replica/gates/check/summary.json', { _provenance: { threshold: 1 }, rows });
  if (results) put('stardust/qa/dynamics-report.json', { _provenance: { operated: true, origin: 'https://main--x--y.aem.page', live, build: buildDigest() }, results }); said.length = 0; console.log = (l) => said.push(l);
  try { return await closeRun(['--source', site, '--live', live], t); } finally { console.log = log; }
};
const good = [{ feature: 'menu', id: 'menu', type: 'click-changes', pass: true, detail: '' }]; const last = () => said.at(-1);
await check('done: nothing is left', async () => { assert.equal(await run([], good), 0, said.join('\n')); assert.match(last(), /^close-run: done · 1 of 2 pages pass, 2 of 2 features, owner 0, check_cannot_see 0, look_once 0$/); assert.equal(said.filter((l) => /^by hand, fails nothing: not compared yet: pointer/.test(l)).length, 1, 'told, no other answer'); assert.match(JSON.parse(readFileSync('stardust/replica/closing.json', 'utf8')).byHand, /not compared yet/); });
await check('how often the run opened the live site is a line for the report, from its own list: other hosts and broken lines are left out', async () => {
  const at = (h, url) => ({ at: `2026-01-02T${h}:05:00.000Z`, url }); assert.equal(visitsLine([at('12', `${site}/a`), at('09', `${site}/a`), at('10', `${site}/b`), at('23', 'https://other.example/')], site), "the live site was opened 3 times by this run's browser (2 addresses), between 2026-01-02 09:05 and 2026-01-02 12:05 UTC: its visitor figures can contain these visits"); assert.equal(visitsLine([], site), null);
  put('stardust/replica/live-loads.jsonl', `${JSON.stringify(at('09', `${site}/a`))}\nbroken\n`); try { assert.equal(await run([], good), 0); assert.equal(said.filter((l) => /^for the report — the live site was opened 1 time by/.test(l)).length, 1, said.join('\n')); } finally { rmSync('stardust/replica/live-loads.jsonl'); }
});
await check('font files whose family no text in fonts/ names are a line for the owner, each of them, and change no answer', async () => {
  const two = ['free-sans-400.woff2', 'free-sans-600.woff2', 'brand-serif-bold.woff2', 'BrandSerif-Italic.ttf', 'brandserif.0a1b2c3d.woff']; const bought = two.slice(2).join(', '); assert.equal(fontsLine([]), ''); assert.equal(fontsLine(['readme.md']), '');
  assert.ok(fontsLine(two).startsWith(`no text in fonts/ says which licence ${two.join(', ')} have:`)); assert.ok(fontsLine(two, 'Copyright The Free Sans Project Authors').startsWith(`no text in fonts/ says which licence ${bought} have:`), 'the licence of one says nothing of another'); assert.equal(fontsLine(two, '| Brand Serif | bought |\nFree Sans: OFL'), '');
  put('fonts/brand-serif-bold.woff2', 'x'); put('fonts/OFL.txt', 'Free Sans'); try { assert.equal(await run([], good), 0); assert.match(said.join('\n'), /^for the owner's list — no text in fonts\/ says which licence brand-serif-bold\.woff2 has:/m); put('fonts/LICENSING.md', 'Brand Serif'); await run([], good); assert.ok(!said.some((l) => /fonts\//.test(l))); } finally { rmSync('fonts', { recursive: true }); }
});
await check('what is still to repair and fails nothing is named, and changes no answer: a photo that came too small, a widget without a link', async () => {
  const small = { slug: 'n', path: '/n', pass: true, widths: { 360: { pass: true, pictures: { first: null, soft: [{ src: `${site}/card.jpg`, ours: 'https://x.test/media_1.jpg?width=750', shown: 300, live: 2400, px: 750 }] } } } };
  assert.equal(await run([small], [...good, { feature: 'map', id: 'map', type: 'link-without-data', pass: true, repair: true, detail: 'no link to it' }]), 0, said.join('\n'));
  assert.match(said.join('\n'), /^REPAIR — \/n: photo \/card\.jpg: ours has 750 px, the live page's 2400/m); assert.match(said.join('\n'), /^REPAIR — map: no link to it$/m); assert.match(last(), /^close-run: done · .*, to repair 2$/);
});
await check('what still leads to the old site is one line for the owner with its list in a file, and changes no answer; gone when nothing does', async () => {
  put('content/index.html', `<a href="${site}/team">Team</a><a href="${site}/">Home</a>`); assert.equal(await run([], good), 0, said.join('\n'));
  assert.match(said.join('\n'), /^for the owner's list — before 127\.0\.0\.1:\d+ points to the new site: 1 address in it still leads .*links in pages 1 \(\/team\)/m); assert.match(readFileSync('stardust/replica/before-the-domain-moves.md', 'utf8'), /\| \/team \| content\/index\.html \|/);
  put('content/index.html', ''); assert.equal(await run([], good), 0); assert.doesNotMatch(said.join('\n'), /owner's list/); assert.ok(!existsSync('stardust/replica/before-the-domain-moves.md'));
});
await check('the tags that start on the customer\'s domain are a line for the owner; a cookie service that comes with them shows its button there', async () => {
  const tags = { feature: 'tags of the live site', type: 'tags', pass: true, off: false, host: 'www.example.com', why: 'x', starts: ['Google Tag Manager GTM-ABC1234, which brings Civic along'], notes: [], carries: ['Civic'], detail: 'x' };
  put('stardust/current/pages/s.json', { slug: 's', url: `${site}/s`, dynamic: { thirdPartyScriptHosts: [{ host: 'cc.cdn.civiccomputing.com', count: 1 }] } }); put('stardust/current/pages/s.html', '<div id="ccc"></div>');
  assert.equal(await run([], [...good, tags]), 0, said.join('\n')); assert.match(said.join('\n'), /^for the owner's list — \*\*These start by themselves on www\.example\.com\*\*.*GTM-ABC1234/m); assert.match(said.join('\n'), /^for the report — .*cookie button of Civic here.*On your own domain the service shows it itself\./m);
  await run([], [...good, { ...tags, off: true, carries: [] }]); assert.match(said.join('\n'), /^for the owner's list — \*\*The site's tags are written and switched OFF/m); rmSync('stardust/current/pages/s.json'); rmSync('stardust/current/pages/s.html');
});
await check('what the live pages ask and the feature list does not name is named, and changes no answer; a reason to leave it out is enough and asks for no new replay', async () => {
  put('stardust/current/pages/s.json', { slug: 's', url: `${site}/s`, dynamic: { endpoints: [{ method: 'GET', host: new URL(site).host, path: '/api/shares', query: [], contentType: 'application/json', status: 200 }] } });
  assert.equal(await run([], good), 0, said.join('\n')); assert.match(said.join('\n'), /^not in the feature list — \/api\/shares: GET application\/json; 1 page \(s\)$/m); assert.equal(JSON.parse(readFileSync('stardust/replica/closing.json', 'utf8')).unnamed.length, 1);
  const before = buildDigest(); put('stardust/dynamics/parity.json', { features: [], leftOut: [] }); const without = buildDigest(); put('stardust/dynamics/parity.json', { features: [], leftOut: [{ service: '/api/shares', why: 'private' }] }); assert.equal(buildDigest(), without); assert.notEqual(before, without);
  rmSync('stardust/current/pages/s.json');
});
await check('a page the server answered with a sister site\'s is open; two versions of a page are only named', async () => {
  const f = 'stardust/current/other-site.json'; put(f, [{ slug: 'c', at: 'saved', url: `${site}/c`, words: { here: ['a@x.test'], there: ['b@x.test'] } }]); assert.equal(await run([], good), 0, said.join('\n')); assert.match(said.join('\n'), /^for the report — c: .*"a@x\.test", elsewhere "b@x\.test"/m);
  put(f, [{ slug: 'a', at: 'saved', url: `${site}/a`, host: 'sister.test', tries: ['sister.test'], open: true }]); assert.equal(await run([], good), 2, said.join('\n')); assert.match(said.join('\n'), /^open — a is not captured \(the saved page\): .*sister\.test/m);
  put(f, [{ slug: 'a', at: 360, url: `${site}/a`, words: { here: ['a@x.test'], there: ['b@x.test'] }, open: true }]); const row = { slug: 'a', path: '/a', url: `${site}/a`, pass: false, widths: { 360: { pass: false, away: true, error: 'not judged', reasons: ['not judged'] }, 1440: { pass: true, reasons: [] } } };
  assert.equal(await run([row], good), 2); assert.deepEqual(said.filter((l) => l.startsWith('open')).map((l) => l.slice(0, 40)), ['open — a is not captured at 360 px: the '], 'once, and not as a fault of our page'); rmSync(f);
});
await check('owner_needed: the file is gone on the live site, and the page differs only in its place', async () => {
  process.env.LEFT = 'failed: 1 — /a'; assert.equal(await run([page('a', 'gone.png', { 360: [] })], good), 3, said.join('\n')); assert.match(said.join('\n'), /owner — \/a at 360: the live page shows a broken picture, .*gone\.png answers 404 there.*To do: put the file back/);
  assert.match(said.join('\n'), /"event":"blocked","detail":"owner_needed: \/a at 360/); assert.equal(asked.filter((u) => u === '/gone.png').length, 2, 'asked twice');
});
await check('open: the same page fails at another width for something else', async () => { assert.equal(await run([page('a', 'gone.png', { 360: [], 1440: [ELSEWHERE] })], good), 2); assert.match(said.join('\n'), /open — \/a at 1440: something the live page does not show/); assert.doesNotMatch(said.join('\n'), /status\.jsonl/); });
await check('open: the file answers, or is gone only once', async () => { assert.equal(await run([page('b', 'there.png', { 360: [] })], good), 2); assert.equal(await run([page('c', 'once.png', { 360: [] })], good), 2); });
await check('the verdict on the pictures outlives them, for the same check only', async () => {
  const row = page('a', 'gone.png', { 360: [] }); assert.equal(await run([row], good), 3); rmSync('stardust/replica/gates/all-360/a/eds.png'); assert.equal(await run([row], good), 3, said.join('\n'));
  row.widths[360].doc = 'other'; assert.equal(await run([row], good), 2); assert.match(said.join('\n'), /pictures are not here any more/);
});
await check('a refused service at two places of a page: what we draw wrong between them stays open', async () => {
  const at = 'https://films.test/embed/ab12cd34ef'; const D = 'stardust/replica/gates/all-360/w'; const TOP = [20, 20, 320, 60]; const LOW = [20, 500, 320, 60]; const frame = (box) => ['iframe', { src: at }, box, {}]; const row = page('w', 'there.png', { 360: [] });
  const refused = [...good, { feature: 'film', id: 'film', type: 'outside', owner: true, pass: false, detail: 'refused', allow: 'allow us', refused: [{ page: '/w', address: at }] }];
  put(`${D}/live-snapshot.json`, look(['body', {}, [0, 0, 360, 600], {}, frame(TOP), ['p', {}, [20, 200, 300, 10], { own: 'text' }], frame(LOW)]));
  put(`${D}/eds.png`, draw(TOP, LOW)); assert.equal(await run([row], refused), 3, said.join('\n')); put(`${D}/eds.png`, draw(TOP, [20, 250, 80, 60], LOW)); assert.equal(await run([row], refused), 2, said.join('\n')); assert.match(said.join('\n'), /open — \/w at 360/);
});
await check('a file the run was refused is the owner\'s only when the run names the page, the address and the status', async () => {
  const file = 'https://cdn.films.test/v/clip.mp4'; const f = (x) => [{ id: 'menu', outside: [{ host: 'films.test', owner: 'give us the file', refusedFiles: [x] }] }];
  assert.deepEqual(filesRefused(f({ on: '/f', address: file, status: 403 })), [{ page: '/f', address: file, status: 403, allow: 'give us the file' }]); for (const x of [{ on: '/f', address: file }, { on: '/f', status: 403 }, { address: file, status: 403 }, { on: '/f', address: file, status: 200 }]) assert.deepEqual(filesRefused(f(x)), []);
  const D = 'stardust/replica/gates/all-360/f'; const row = page('f', 'there.png', { 360: [] }); const text = "clip.mp4 does not play here: put its file into the site's own media, not into the service's player";
  row.widths[360].reasons = [`film: ${text}`]; row.widths[360].content = [{ kind: 'film', text }]; put(`${D}/baseline.json`, { films: [{ src: `${file}?x=1`, area: [20, 20, 320, 60] }] });
  process.env.LEFT = 'failed: 1 — /f'; assert.equal(await run([row], good), 2, 'nothing said: ours');
  assert.equal(await run([row], good, tools, [{ ...f({ on: '/f', address: file, status: 403 })[0], id: 'film', feature: 'film', status: 'done' }]), 3, said.join('\n')); assert.match(said.join('\n'), /^owner — \/f at 360: the file .*clip\.mp4 was refused to us \(answers 403\)\. To do: give us the file/m);
});
await check('check_cannot_see: counted in the last line, and only with a test that passes', async () => {
  const bad = [...good, { feature: 'finder', id: 'finder', type: 'new-entry', pass: false, detail: 'not shown' }]; put('proof.mjs', ''); assert.equal(await run([], bad), 4, said.join('\n')); assert.match(last(), /^close-run: check_cannot_see · .*1 of 2 features, owner 0, check_cannot_see 1, look_once 0$/); put('proof.mjs', 'process.exit(1)'); assert.equal(await run([], bad), 2);
});
await check('a film refused on our page only stays open, with one fixed line to end by; beside any other open line there is none', async () => {
  const film = { feature: 'film', id: 'other', type: 'video-plays', pass: false, onlyHere: '/about', detail: 'refused, twice, and plays on the source' }; const line = () => said.filter((l) => /"event":"blocked"/.test(l));
  assert.equal(await run([], [...good, film, { ...film, feature: 'film (live 1)', detail: 'other words' }]), 2, said.join('\n')); assert.match(last(), /^close-run: open/); const [first] = line(); assert.match(first, /"detail":"open: a person has to press play once, in an ordinary browser, on https:\/\/main--x--y\.aem\.live\/about\. .*not ruled out/);
  await run([], [...good, { ...film, detail: 'measured again' }]); assert.deepEqual(line(), [first], 'the same words each time'); assert.equal(await run([], [film, { ...good[0], pass: false }]), 2); assert.deepEqual(line(), []); assert.equal(await run([], [{ ...film, onlyHere: undefined }]), 2); assert.deepEqual(line(), []);
});
await check('look_once: a service that refuses every machine is no failed feature; beside an owner\'s part it is only counted, beside an open line it closes nothing', async () => {
  const film = { feature: 'finder', id: 'other', type: 'video-plays', pass: false, person: true, detail: 'takes this machine for a robot, on the source too' }; assert.equal(await run([], [...good, film]), 5, said.join('\n')); assert.match(last(), /^close-run: look_once · .*owner 0, check_cannot_see 0, look_once 1$/); assert.match(said.join('\n'), /"event":"blocked","detail":"look_once: finder/);
  assert.equal(await run([page('a', 'gone.png', { 360: [] })], [...good, film]), 3); assert.match(last(), /owner 1, .*look_once 1$/); assert.equal(await run([], [film, { ...good[0], pass: false }]), 2);
});
await check('look_once: a page that passes with a drawing no check sees, built, counts beside the passes; one that draws nothing by itself is for the report only', async () => {
  const row = (slug, answer) => ({ slug, path: `/${slug}`, pass: true, widths: { 360: { pass: true, reasons: [], unseen: [{ kind: 'empty', name: 'canvas.a', answer }] }, 1440: { pass: true, reasons: [], unseen: [{ kind: 'empty', name: 'canvas.a', answer }] } } }); const wave = row('w', { why: 'a violet wave', place: 'https://x.test/a.js, character 9', built: 'blocks/wave' }); const press = row('p', { why: 'filled after a press', place: 'https://x.test/b.js, character 7' });
  assert.equal(await run([press], good), 0, said.join('\n')); assert.match(said.join('\n'), /^for the report — \/p at 360, 1440: canvas\.a shows nothing by itself on the live page, by the run's own reading of the script: filled after a press \(https:\/\/x\.test\/b\.js, character 7\)$/m); assert.match(last(), /^close-run: done · 1 of 2 pages pass \(1 on the run's own reading of a script\), .*look_once 0$/);
  assert.equal(await run([wave, press], good), 5, said.join('\n')); assert.match(said.join('\n'), /^a person looks once — \/w at 360, 1440: canvas\.a .*blocks\/wave/m); assert.match(last(), /^close-run: look_once · 1 of 2 pages pass \(1 after one look by a person, 1 on the run's own reading of a script\), .*look_once 1$/); assert.equal(JSON.parse(readFileSync('stardust/replica/closing.json', 'utf8')).lookOnce.length, 1);
});
await check('a text that ends by itself passes on the run\'s own reading, and is counted as such', async () => {
  const row = { slug: 'l', path: '/l', pass: true, widths: { 1440: { pass: true, reasons: [], unseen: [{ kind: 'ends', name: 'Last day in cards', answer: { why: 'the offer ends', place: 'https://x.test/a.js, character 9' } }] } } };
  assert.equal(await run([row], good), 0, said.join('\n')); assert.match(said.join('\n'), /^for the report — \/l at 1440: Last day in cards ends by itself on the live page too, by the run's own reading/m); assert.match(last(), /pages pass \(1 text\(s\) that end by themselves, by the run's own reading\),/);
});
await check('rounds_used: only when every page that fails has every check used, and nothing else is open', async () => {
  const row = page('a', 'gone.png', { 1440: [ELSEWHERE] }); const record = (more) => put('stardust/replica/gates/check/pages/a.json', { slug: 'a', again: true, late: true, widths: { 1440: { pass: false, fails: 3 }, 2560: { pass: true } }, ...more });
  record(); assert.equal(await run([row], good), 6, said.join('\n')); assert.match(said.join('\n'), /"event":"blocked","detail":"rounds_used: \/a at 1440: something/); assert.match(last(), /^close-run: rounds_used/);
  assert.equal(await run([row], [{ ...good[0], pass: false }]), 2, 'a feature is open'); process.env.LEFT = 'failed: 1 — /a|not live: 1 — /z'; assert.equal(await run([row], good), 2, 'a page is not live'); process.env.LEFT = 'failed: 1 — /a';
  record({ late: undefined }); assert.equal(await run([row], good), 2, 'its late check is still to come'); rmSync('stardust/replica/gates/check/pages/a.json'); assert.equal(await run([row], good), 2, 'no record');
});
await check('a page with no fault but actions nobody had time for, in two checks in a row: check_cannot_see, by name; after one check, or beside a fault, open', async () => {
  const line = 'not judged, no fault of the page and no round used: there was no time left for action "slider at 800" cannot be used: no time left for 6 of its 6 dots'; const row = (n, more = {}) => ({ slug: 't', path: '/t', url: `${site}/t`, pass: false, widths: { 360: { pass: false, owed: true, timeUp: n, reasons: [line] }, 1440: { pass: true, reasons: [] }, ...more } });
  process.env.LEFT = 'failed: 1 — /t'; assert.equal(await run([row(2)], good), 4, said.join('\n')); assert.match(said.join('\n'), /^the check cannot see — \/t at 360: not judged, no fault[^\n]*"slider at 800"/m); assert.match(last(), /check_cannot_see 1,/);
  assert.equal(await run([row(1)], good), 2); assert.equal(await run([row(0)], good), 2); assert.equal(await run([row(2, { 1440: { pass: false, reasons: ['overflow +9px'] } })], good), 2); process.env.LEFT = '';
});
await check('a check that still runs or was stopped: no answer', async () => {
  const err = console.error; const told = []; assert.equal(await run([], good), 0); const f = 'stardust/replica/gates/check/summary.json'; const before = readFileSync('stardust/replica/closing.json', 'utf8'); put(f, { ...JSON.parse(readFileSync(f, 'utf8')), state: 'NOT FINISHED: this check still runs (process 1)' }); said.length = 0;
  console.error = (l) => told.push(l); console.log = (l) => said.push(l); try { assert.equal(await closeRun(['--source', site, '--live', live], tools), 1); } finally { console.error = err; console.log = log; }
  assert.match(told.join(), /^close-run: no answer\. NOT FINISHED: this check still runs/); assert.deepEqual(said, []); assert.equal(readFileSync('stardust/replica/closing.json', 'utf8'), before);
});
await check('a check that was stopped, its process gone: what to start, ready to use; a page it left without a verdict is named with its --again', async () => {
  const gone = spawnSync(process.execPath, ['-e', '']).pid; const err = console.error; const told = []; assert.equal(await run([], good), 0); const f = 'stardust/replica/gates/check/summary.json'; put(f, { ...JSON.parse(readFileSync(f, 'utf8')), state: `NOT FINISHED: this check still runs (process ${gone})` });
  console.error = (l) => told.push(l); try { assert.equal(await closeRun(['--source', site, '--live', live], tools), 1); } finally { console.error = err; }
  assert.match(told.join(), /its process is gone\. Start it again, it does the rest: node \S*run-bg\.mjs start --name again --slots 9 -- node \S*check-once\.mjs check --eds-host https?:\S+\. Then this command again$/);
  const bad = { slug: 't', path: '/t', url: `${site}/t`, pass: false, widths: { 1440: { pass: false, pct: 3, fails: 3, reasons: ['pixel 3%'] } } }; const at = `stardust/replica/gates/check/pages/${bad.slug}.json`; const page = (more) => put(at, { slug: bad.slug, path: bad.path, widths: bad.widths, pending: '1440', ...more });
  page({ by: gone }); assert.equal(await run([bad], good), 2); assert.match(said.join('\n'), new RegExp(`do this first — not judged, [^\\n]*: ${bad.path}\\. No other page waits[^\\n]*check-once\\.mjs check --eds-host \\S+ --again`)); assert.equal(JSON.parse(readFileSync(at, 'utf8')).by, gone, 'only a check changes it');
  const works = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }); page({ by: works.pid }); assert.equal(await run([bad], good), 2); works.kill(); assert.doesNotMatch(said.join('\n'), /do this first/, 'it is judged at this moment'); rmSync(at);
});
await check('any other gap of the delivery keeps it open; a report about another build is made again', async () => {
  process.env.LEFT = 'not live: 1 — /z'; assert.equal(await run([], good), 2); process.env.LEFT = ''; put('content/new.html', '<p>x</p>'); const at = readFileSync('stardust/qa/dynamics-report.json', 'utf8'); assert.equal(await run([], null, { ...tools, features: replayed }), 2); assert.notEqual(readFileSync('stardust/qa/dynamics-report.json', 'utf8'), at); assert.match(said.join('\n'), /menu \(click-changes\): new/);
});
process.chdir(home); server.closeAllConnections(); server.close(); rmSync(cwd, { recursive: true, force: true }); console.log(failed ? `\nclose-run: ${failed} check(s) failed` : '\nclose-run: all checks passed'); process.exit(failed ? 1 : 0);
