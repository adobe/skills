// A site of more than 150 pages: the live pictures are kept as small copies, on refs of the git server; the PNGs go once a page has all its widths.
// A fresh clone has none of them, gets those it needs from the server and loads nothing of the live site again and checks a page against the same pictures; those of a page that passed go again,
// those of a page that fails stay to be looked at. The same site with fewer pages has its PNGs and no copies, as before.
// Run: node plugins/stardust/skills/replica/scripts/test/check-once-many.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { siteFixture } from './lib/check-fixture.mjs';

const text = (p) => `<header><button aria-expanded="false" onclick="this.nextElementSibling.hidden=!this.nextElementSibling.hidden">Menu</button><nav hidden><a href="/home">Home</a></nav></header><main><h1>${p}</h1><p>${'A page of the site with its own words. '.repeat(12)}</p></main>`;
let broken = false; const s = await siteFixture('check-once-many', { slugs: ['home', 'first', 'second'], css: 'body{margin:0;font:16px/1.5 Arial}main{padding:20px}[hidden]{display:none}', body: (p, side) => (broken && p === 'second' && side === 'build' ? text(p).replace('<h1>', '<h1 style="background:#c00;height:200px">') : text(p)) });
if (s) {
  const G = join(s.cwd, 'stardust/replica/gates/all-360'); const files = (p) => readdirSync(join(G, p)); const copies = (d) => readdirSync(join(G, d)).filter((f) => f.endsWith('.px')); const only = ['--only', 'home,first,second']; const png = (p) => existsSync(join(G, p, 'baseline.png')); const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd, encoding: 'utf8' });
  const small = s.get('stardust/state.json');
  await s.check('up to 150 pages: PNGs, no copies', async () => { const r = await s.freeze(...only); assert.equal(r.code, 0, r.out); assert.ok(png('first') && png('second')); assert.deepEqual(copies('first'), []); });
  const state = JSON.parse(small); const { url } = state.pages[0]; s.put('stardust/state.json', JSON.stringify({ ...state, pages: [...state.pages, ...Array.from({ length: 150 }, (_, i) => ({ slug: `more-${i}`, url: url.replace(/home$/, `more-${i}`), title: 'x', type: 'more', status: 'extracted' }))] }));
  await s.check('above it: copies, and the PNGs are gone; not those of the home page, whose menus the others share', async () => {
    const before = s.loads.live; const r = await s.freeze(...only); assert.equal(r.code, 0, r.out); assert.equal(s.loads.live, before); assert.doesNotMatch(r.out, /stay PNG/);
    for (const p of ['home', 'first', 'second']) { assert.equal(copies(p).length, 1, `${p}: ${files(p)}`); assert.equal(copies(join(p, 'actions')).length, readdirSync(join(G, 'home', 'actions')).filter((f) => f.endsWith('.png')).length ? copies(join(p, 'actions')).length : 0); }
    assert.equal(png('first') || png('second'), false); assert.equal(png('home'), true); assert.equal(readdirSync(join(G, 'first', 'actions')).some((f) => f.endsWith('.png')), false); assert.ok(copies('home/actions').length > 0);
  });
  const away = mkdtempSync(join(tmpdir(), 'many-clone-')); const server = join(away, 'server.git'); const sends = (p) => JSON.parse(readFileSync(join(s.cwd, 'stardust/replica/pictures', readdirSync(join(s.cwd, 'stardust/replica/pictures'))[0]), 'utf8')).files.filter((f) => f.includes(`/${p}/`)).length;
  await s.check('a git server: freeze sends what is ten minutes old, by itself; one that refuses is said in one line, and the freeze is as good as ever', async () => {
    git(s.cwd, 'init', '-q', '-b', 'main'); git(away, 'init', '-q', '--bare', '-b', 'main', server); git(s.cwd, 'remote', 'add', 'origin', `file://${join(away, 'nowhere.git')}`); const old = Date.now() / 1000 - 700; for (const p of ['home', 'first', 'second']) for (const f of copies(p)) utimesSync(join(G, p, f), old, old);
    process.env.STARDUST_PUSH_PAUSE_MS = '20'; let r = await s.freeze(...only); assert.equal(r.code, 0, r.out); assert.equal((r.out.match(/^NOW: the small live pictures did not get to the git server: .*nowhere/gm) || []).length, 1, r.out); assert.equal(copies('first').length, 1); git(s.cwd, 'remote', 'set-url', 'origin', `file://${server}`);
    r = await s.freeze(...only); assert.equal(r.code, 0, r.out); assert.doesNotMatch(r.out, /did not get to/); assert.ok(sends('first') >= 1 && sends('home') > 1, r.out); assert.match(git(server, 'for-each-ref', '--format=%(refname)'), /^refs\/stardust\/pictures\/[0-9a-f]{12}$/m);
  });
  await s.check('a fresh clone, made before the lists were committed, has no picture and loads nothing of the live site again', async () => {
    copyFileSync(fileURLToPath(new URL('../../../stardust/reference/stardust.gitignore', import.meta.url)), join(s.cwd, 'stardust/.gitignore')); git(s.cwd, 'add', '-A', 'stardust/replica/gates/check', 'stardust/.gitignore'); git(s.cwd, 'commit', '-qm', 'x');
    git(away, 'clone', '-q', '--depth', '1', `file://${s.cwd}`, 'c'); rmSync(join(s.cwd, 'stardust/replica'), { recursive: true }); renameSync(join(away, 'c/stardust/replica'), join(s.cwd, 'stardust/replica')); assert.ok(!existsSync(G), 'nothing of the live pages'); const before = s.loads.live; const r = await s.freeze(...only); assert.equal(r.code, 0, r.out); assert.equal(s.loads.live, before, r.out); assert.match(r.out, /3 of 3 references ready \(3 pages × 1 widths, 3 already there/); assert.match(r.out, /1 group\(s\) of live pictures were on the git server/); assert.ok(!existsSync(join(G, 'first', 'baseline.png')) && copies('first').length === 0, 'not fetched before it is needed');
  });
  await s.check('its pages are checked against the same pictures; the PNGs of one that passed go, those of one that fails stay', async () => {
    broken = true; process.env.STARDUST_FREE_BYTES = '2400000000'; const before = s.loads.live; const r = await s.run(...only); delete process.env.STARDUST_FREE_BYTES;
    assert.equal(r.out.match(/^NOW: only 2\.4 GB are free/gm)?.length, 1, r.out); assert.equal(git(s.cwd, 'config', '--local', '--get', 'gc.bigPackThreshold').trim(), '256m'); assert.equal(s.record('first').pass, true, r.out); assert.equal(s.record('first').pct, 0); assert.equal(s.record('first').actions.problems?.length || 0, 0, JSON.stringify(s.record('first').actions)); assert.equal(s.record('second').pass, false); assert.equal(s.loads.live, before);
    assert.equal(png('first'), false); assert.equal(png('second'), true); assert.deepEqual([copies('first').length, copies('second').length], [0, 0], 'so little room: what is on the server left the disk');
  });
  await s.check('and when it is right, they go as well', async () => { broken = false; const r = await s.run('--only', 'second'); assert.equal(s.record('second').pass, true, r.out); assert.equal(png('second'), false); });
  const fetchAll = () => execFileSync(process.execPath, [fileURLToPath(new URL('../live-pictures.mjs', import.meta.url)), 'fetch'], { cwd: s.cwd }); const again = () => rmSync(join(s.cwd, 'stardust/replica/gates/check/pages/first.json'));
  await s.check('a copy that is damaged and was sent: it is fetched again, and nothing of the live site is loaded', async () => {
    fetchAll(); const [name] = copies('first'); const f = join(G, 'first', name); const good = readFileSync(f); const b = Buffer.from(good); b[b.length - 3] ^= 255; writeFileSync(f, b); again(); const before = s.loads.live; const r = await s.run('--only', 'first'); // eslint-disable-line no-bitwise
    assert.doesNotMatch(r.out, /damaged/); assert.equal(s.loads.live, before, r.out); assert.equal(s.record('first').pass, true, r.out); assert.deepEqual(readFileSync(f), good);
  });
  await s.check('one that is nowhere else: the page counts as not captured; the check says so, loads this page alone again, once, and judges it by the new picture', async () => {
    rmSync(join(s.cwd, 'stardust/replica/pictures'), { recursive: true }); git(s.cwd, 'remote', 'remove', 'origin'); const [name] = copies('first'); const f = join(G, 'first', name); const b = readFileSync(f); b[b.length - 3] ^= 255; writeFileSync(f, b); again(); const before = s.loads.live; const r = await s.run('--only', 'first,second'); // eslint-disable-line no-bitwise
    assert.match(r.out, /^first 360: .*damaged and was taken away/m); assert.equal(s.loads.live, before + 1, r.out); assert.equal(s.record('first').pass, true, r.out); assert.equal(s.record('second').pass, true, r.out); assert.equal(copies('first').length, 1); assert.notEqual(copies('first')[0], name, 'a picture of the new load');
  });
  await s.check('what was captured before all loads of the site ended is kept as well', async () => {
    rmSync(join(G, 'first'), { recursive: true }); assert.equal((await s.freeze(...only)).code, 0); execFileSync(process.execPath, [fileURLToPath(new URL('../live-pictures.mjs', import.meta.url)), 'open', 'first'], { cwd: s.cwd }); for (const f of copies('first')) rmSync(join(G, 'first', f));
    s.put(`stardust/replica/live-stopped/${new URL(url).hostname}.json`, JSON.stringify({ at: 'now', url, marker: 'CAPTCHA page', final: true })); await s.freeze(...only); assert.equal(copies('first').length, 1); assert.equal(png('first'), false);
  });
  rmSync(away, { recursive: true, force: true }); await s.end();
}
