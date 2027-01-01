// The live site refuses a page of a freeze. All loads stop at once; one more load asks whether it answers again, and no other.
// Refused again: nothing more is loaded, what is captured stays, and the line for the run's record is there. Answered: the loads go on one at a
// time; the page alone that is refused is asked for once more as the last, then named: not passed, not gone. A second page ends all loads.
// The live side is this machine's own network address: no request leaves it.
// Run: node plugins/stardust/skills/replica/scripts/test/check-once-refused.test.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { siteFixture } from './lib/check-fixture.mjs';

const liveHost = Object.values(networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal)?.address;
if (!liveHost) { console.log('skip  check-once-refused (this machine has no network address of its own)'); process.exit(0); }
const slugs = ['home', 'one', 'two', 'three', 'four']; const LIVE = (p) => `<header><a href="/home">Home</a></header><main><h1>${p}</h1><p>${'A page of the site with its own words. '.repeat(12)}</p></main>`;
const DENIED = '<h1>Access Denied</h1><p>You don\'t have permission to access this page on this server.</p><p>Reference #18.2f3e1202.1700000000.5f1a2b3c</p>';
const site = (name, how) => siteFixture(name, { slugs, liveHost, width: '360,1440', css: 'body{margin:0;font:16px/1.5 Arial}main{padding:20px}', env: { STARDUST_LIVE_PACE_MS: '0', STARDUST_LIVE_STATE: '0' }, status: (p, side) => (side === 'live' ? how.status(p) : 200), body: (p, side) => (side === 'live' && how.status(p) === 403 ? DENIED : LIVE(p)) });
const has = (s, p, w = 360) => existsSync(join(s.cwd, `stardust/replica/gates/all-${w}/${p}/baseline.json`)); const live = (s) => s.asked.filter((x) => x.side === 'live').map((x) => x.page);
const phase = (s) => { const d = join(s.cwd, 'stardust/replica/live-stopped'); return existsSync(d) ? JSON.parse(readFileSync(join(d, readdirSync(d).find((f) => f.endsWith('.json'))), 'utf8')) : null; };
const NAMES = ['all', 'one', 'two', 'once'];
if (!process.argv[2]) { // each site is a project of its own, in a process of its own (the fixture ends its process)
  const { spawn } = await import('node:child_process'); let bad = 0; const todo = [...NAMES]; const lane = async () => { for (let n = todo.shift(); n; n = todo.shift()) { const c = spawn(process.execPath, [process.argv[1], n], { stdio: ['ignore', 'pipe', 'inherit'] }); let out = ''; c.stdout.on('data', (d) => { out += d; }); bad += await new Promise((ok) => { c.on('close', (x) => ok(x ? 1 : 0)); }); console.log(out.trim()); } }; await Promise.all([lane(), lane()]); process.exit(bad ? 1 : 0); // two at once
}
const which = process.argv[2];
if (which === 'all') {
  const box = {}; const s = await site('refused-all', { status: () => (live(box.s).length > 2 ? 403 : 200) }); if (!s) process.exit(0); box.s = s;
  await s.check('a site that refuses every page from a moment on is asked once more and then nothing', async () => {
    const r = await s.freeze(); assert.equal(r.code, 2, r.out); const l = live(s); assert.ok(l.length <= 5, `${l.length} loads: ${l.join()}`); // two that were given, two at once that were refused, the one retry
    assert.ok(has(s, 'home') && has(s, 'home', 1440), r.out); assert.equal(phase(s).phase, 'ended'); const line = r.out.split('\n').filter((x) => /STOPPED/.test(x)); assert.equal(line.length, 1, r.out);
    assert.match(line[0], /^NOW: STOPPED: \S+ refused this machine: .*Now commit what is there.*blocked --detail "bot_protection: http\S+ answered .*(403|denial)/); assert.match(r.out, /2 of 10 references ready/);
  });
  await s.check('a freeze that is started again asks for nothing, and keeps what is there', async () => { const before = live(s).length; const r = await s.freeze(); assert.equal(r.code, 2); assert.equal(live(s).length, before, r.out); assert.ok(has(s, 'home')); assert.match(r.out, /2 already there/); });
  await s.end();
}
if (which === 'one') {
  const s = await site('refused-one', { status: (p) => (p === 'two' ? 403 : 200) }); if (!s) process.exit(0);
  await s.check('one page that is refused while the others are given: two loads of it at most beside the last one, all others whole, one load at a time', async () => {
    const r = await s.freeze(); assert.equal(r.code, 2, r.out); for (const p of ['home', 'one', 'three', 'four']) assert.ok(has(s, p) && has(s, p, 1440), `${p}: ${r.out}`); assert.equal(has(s, 'two'), false);
    const l = live(s); assert.ok(l.filter((p) => p === 'two').length <= 3, l.join()); assert.equal(l[l.length - 1], 'two'); assert.equal(phase(s).phase, 'slow'); assert.match(r.out, /8 of 10 references ready.*refused by the live site: two/); assert.doesNotMatch(r.out, /STOPPED/);
    const c = s.steps('capture'); const from = c.findIndex((x) => x.retry); assert.ok(from > 0, JSON.stringify(c)); const t = c.slice(from).map((x) => [Date.parse(x.at) - x.took * 1000, Date.parse(x.at)]); for (let i = 1; i < t.length; i += 1) assert.ok(t[i][0] >= t[i - 1][1] - 250, `two at once: ${JSON.stringify(c.slice(from))}`);
  });
  await s.check('a check says so of that page, and never that it passed', async () => { const r = await s.run('--only', 'two'); assert.notEqual(r.code, 0); assert.match(r.out, /refused by the live site/); assert.equal(existsSync(join(s.cwd, 'stardust/replica/gates/check/pages/two.json')) && Object.values(s.file('two').widths || {}).some((x) => x.pass), false); });
  await s.end();
}
if (which === 'two') {
  const s = await site('refused-two', { status: (p) => (['one', 'three'].includes(p) ? 429 : 200) }); if (!s) process.exit(0);
  await s.check('a second page that is refused after the retry was answered ends all loads for good', async () => {
    const r = await s.freeze(); assert.equal(r.code, 2, r.out); assert.equal(phase(s).phase, 'ended'); assert.ok(has(s, 'home') && has(s, 'two'), r.out); assert.equal(has(s, 'four', 1440), false); assert.equal(r.out.split('\n').filter((x) => /^NOW: STOPPED/.test(x)).length, 1, r.out); assert.equal(live(s).filter((p) => p === 'three').length, 1, live(s).join());
  });
  await s.end();
}
if (which === 'once') {
  const box = {}; const s = await site('refused-once', { status: (p) => (p === 'home' && live(box.s).filter((x) => x === 'home').length <= 1 ? 403 : 200) }); if (!s) process.exit(0); box.s = s;
  await s.check('a page that is given again at the end is captured like the others; "the home page has its live pictures" is not said before', async () => {
    const r = await s.freeze(); assert.equal(r.code, 0, r.out); for (const p of slugs) assert.ok(has(s, p) && has(s, p, 1440), `${p}: ${r.out}`); assert.deepEqual(phase(s).refusals, []); assert.doesNotMatch(r.out, /the home page has its live pictures/); assert.match(r.out, /10 of 10 references ready/);
  });
  await s.end();
}
