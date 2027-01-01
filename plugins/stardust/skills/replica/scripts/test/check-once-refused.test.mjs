// The live site refuses a page of a freeze. All loads stop at once, and one page that answered before is asked for.
// Refused as well: nothing more is loaded, what is captured stays, and the line for the run's record is there. Given: a plain 403 is that page's own
// matter, it is not loaded again and is listed, not passed and not gone; the loads go on one at a time. Two such pages in a row, or the sixth, end all
// loads. A wall (429, a vendor's "access denied") is never a page's own: the second one, at any time, ends them.
// The live side is this machine's own network address: no request leaves it.
// Run: node plugins/stardust/skills/replica/scripts/test/check-once-refused.test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { siteFixture } from './lib/check-fixture.mjs';

const liveHost = Object.values(networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal)?.address;
if (!liveHost) { console.log('skip  check-once-refused (this machine has no network address of its own)'); process.exit(0); }
const slugs = ['home', 'one', 'two', 'three', 'four', 'five']; const LIVE = (p) => `<header><a href="/home">Home</a></header><main><h1>${p}</h1><p>${'A page of the site with its own words. '.repeat(12)}</p></main>`;
const DENIED = '<h1>Members only</h1><p>Please sign in.</p>';
const site = (name, how) => siteFixture(name, { slugs, liveHost, width: '360,1440', css: 'body{margin:0;font:16px/1.5 Arial}main{padding:20px}', env: { STARDUST_LIVE_PACE_MS: '0', STARDUST_LIVE_STATE: '0' }, status: (p, side) => (side === 'live' ? how.status(p) : 200), body: (p, side) => (side === 'live' && how.status(p) === 403 ? DENIED : LIVE(p)) });
const has = (s, p, w = 360) => existsSync(join(s.cwd, `stardust/replica/gates/all-${w}/${p}/baseline.json`)); const live = (s) => s.asked.filter((x) => x.side === 'live').map((x) => x.page);
const phase = (s) => { const d = join(s.cwd, 'stardust/replica/live-stopped'); return existsSync(d) ? JSON.parse(readFileSync(join(d, readdirSync(d).find((f) => f.endsWith('.json'))), 'utf8')) : null; };
const only = (s, p) => live(s).filter((x) => x === p).length; const ends = (r) => r.out.split('\n').filter((x) => /^NOW: STOPPED/.test(x)); const whole = (s, l, r) => { for (const p of l) assert.ok(has(s, p) && has(s, p, 1440), `${p} is not there: ${r.out}`); };
/** From the first refusal on, no load begins before the last one has ended. */
const oneAtATime = (s) => { const c = s.steps('capture'); const again = s.steps('asked again'); assert.ok(again.length, 'nobody asked again'); const from = Date.parse(again[0].at) - again[0].took * 1000; const t = [...c, ...again].map((x) => [Date.parse(x.at) - x.took * 1000, Date.parse(x.at)]).filter(([a]) => a >= from - 50).sort((a, b) => a[0] - b[0]); for (let i = 1; i < t.length; i += 1) assert.ok(t[i][0] >= t[i - 1][1] - 250, `two at once: ${JSON.stringify(t)}`); };
const CASES = {
  all: { status: (p, s) => (live(s).length > 2 ? 403 : 200), run: async (s) => {
    await s.check('a site that refuses every page from a moment on is asked once more, for the page that answered before, and then nothing', async () => {
      const r = await s.freeze(); assert.equal(r.code, 2, r.out); const l = live(s); assert.ok(l.length <= 5, `${l.length} loads: ${l.join()}`); assert.equal(l[l.length - 1], 'home'); whole(s, ['home'], r); assert.equal(phase(s).phase, 'ended');
      assert.equal(ends(r).length, 1, r.out); assert.match(ends(r)[0], /refused this machine: .*Now commit what is there.*blocked --detail "bot_protection: http\S+ answered HTTP 403/); assert.match(r.out, /2 of 12 references ready/);
    });
    await s.check('a freeze that is started again asks for nothing, and keeps what is there', async () => { const before = live(s).length; const r = await s.freeze(); assert.equal(r.code, 2); assert.equal(live(s).length, before, r.out); whole(s, ['home'], r); assert.match(r.out, /2 already there/); });
  } },
  own: { status: (p) => (['two', 'four'].includes(p) ? 403 : 200), run: async (s) => {
    await s.check('two pages that are refused by themselves: one load of each, all others whole, one load at a time', async () => {
      const r = await s.freeze(); assert.equal(r.code, 2, r.out); whole(s, ['home', 'one', 'three', 'five'], r); assert.equal(only(s, 'two') <= 2 && only(s, 'four') === 1, true, live(s).join()); // the first one may be on its way at both widths
      assert.equal(phase(s).phase, 'slow'); assert.match(r.out, /8 of 12 references ready.*refused by the live site: two, four/); assert.match(r.out, /NOW: 2 page\(s\) are refused by the live site, which gives others: two, four/); assert.deepEqual(ends(r), []); oneAtATime(s);
    });
    await s.check('not loaded again by another freeze; a check says so, and never that they passed', async () => {
      const before = live(s).length; const f = await s.freeze(); assert.equal(live(s).length, before, f.out); const r = await s.run('--only', 'two'); assert.notEqual(r.code, 0); assert.match(r.out, /refused by the live site/); assert.equal(live(s).length, before, r.out); assert.equal(existsSync(join(s.cwd, 'stardust/replica/gates/check/pages/two.json')) && Object.values(s.file('two').widths || {}).some((x) => x.pass), false);
    });
    await s.check('the owner gets them, with a count of their own', () => {
      const out = execFileSync(process.execPath, ['--input-type=module', '-e', "const m = await import('./stardust/scripts/replica/refused.mjs'); const r = m.refusedRows(); console.log(JSON.stringify({ slugs: [...r.keys()], ...m.refusedLines(r) }));"], { cwd: s.cwd, encoding: 'utf8' }); const x = JSON.parse(out);
      assert.deepEqual(x.slugs, ['two', 'four']); assert.equal(x.count, 2); assert.match(x.report[0], /^2 page\(s\) are refused.*not counted as passed: \/two \(HTTP 403, /); assert.match(x.owner[0].text, /\/two, \/four/);
    });
  } },
  row: { status: (p) => (['two', 'three'].includes(p) ? 403 : 200), run: async (s) => {
    await s.check('two pages in a row that are refused: the end, without another load', async () => { const r = await s.freeze(); assert.equal(r.code, 2, r.out); assert.equal(phase(s).phase, 'ended', r.out); whole(s, ['home', 'one'], r); assert.equal(only(s, 'four') + only(s, 'five'), 0, live(s).join()); assert.equal(only(s, 'three'), 1); assert.equal(ends(r).length, 1, r.out); });
  } },
  wall: { status: (p, s) => (p === 'two' && only(s, 'two') <= 1 ? 429 : p === 'five' ? 429 : 200), run: async (s) => {
    await s.check('a wall is no page\'s own: after the retry its page is asked for again; the second wall ends all loads', async () => { const r = await s.freeze(); assert.equal(r.code, 2, r.out); assert.equal(phase(s).phase, 'ended', r.out); whole(s, ['home', 'one', 'three', 'four'], r); assert.equal(only(s, 'five'), 1, live(s).join()); assert.equal(ends(r).length, 1, r.out); assert.doesNotMatch(r.out, /which gives others/); });
  } },
  once: { status: (p, s) => (p === 'two' && only(s, 'two') <= 1 ? 429 : 200), run: async (s) => {
    await s.check('a page behind a wall that was up once is captured after the others', async () => { const r = await s.freeze(); assert.equal(r.code, 0, r.out); whole(s, slugs, r); assert.equal(phase(s).phase, 'slow'); assert.deepEqual(phase(s).refusals, []); oneAtATime(s); });
  } },
  first: { status: () => 403, run: async (s) => {
    await s.check('the very first load is refused: it is asked for once more, then nothing; nobody says that the home page has its pictures', async () => { const r = await s.freeze(); assert.equal(r.code, 2, r.out); assert.ok(live(s).length <= 3 && live(s).every((p) => p === 'home'), live(s).join()); assert.equal(phase(s).phase, 'ended'); assert.doesNotMatch(r.out, /the home page has its live pictures/); assert.equal(ends(r).length, 1, r.out); });
  } },
};
if (!process.argv[2]) { // each site is a project of its own, in a process of its own (the fixture ends its process); two at once
  let bad = 0; const todo = Object.keys(CASES); const lane = async () => { for (let n = todo.shift(); n; n = todo.shift()) { const c = spawn(process.execPath, [process.argv[1], n], { stdio: ['ignore', 'pipe', 'inherit'] }); let out = ''; c.stdout.on('data', (d) => { out += d; }); bad += await new Promise((ok) => { c.on('close', (x) => ok(x ? 1 : 0)); }); console.log(out.trim()); } }; await Promise.all([lane(), lane()]); process.exit(bad ? 1 : 0); // eslint-disable-line no-loop-func
}
const box = {}; const c = CASES[process.argv[2]]; const s = await site(`refused-${process.argv[2]}`, { status: (p) => c.status(p, box.s) }); if (!s) process.exit(0); box.s = s; await c.run(s); await s.end();
