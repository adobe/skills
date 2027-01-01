#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * A large site is captured in parts: its size is known from the list the crawl was given, while state.json has only the first pages. Small copies of the live pictures, counts and the time a job
 * asks for are those of a large site from the first freeze on; a freeze that began before the list was known takes it up while it runs, the earlier pages too. With 150 pages nothing of it.
 * Real Chrome, local servers.   node check-once-size.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { siteFixture } from './lib/check-fixture.mjs';

const t = await siteFixture('check-once-size', { slugs: ['home', 'one', 'two'], width: '360,768', css: 'body{margin:0;font:16px/1.5 Arial}main{padding:20px}', body: (p) => `<main><h1>Page ${p}</h1><p>${'Words of the page. '.repeat(20)}</p></main>` });
if (!t) process.exit(0);
const SIZE = 'stardust/site-size.json'; const live = JSON.parse(t.get('stardust/state.json')).pages[0].url.replace(/\/home$/, ''); const has = (f) => existsSync(join(t.cwd, f)); const sleep = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const shots = (p, w) => readdirSync(join(t.cwd, `stardust/replica/gates/all-${w}/${p}`)).filter((f) => f.startsWith('baseline.')); const packed = (p) => [360, 768].every((w) => shots(p, w).some((f) => /\.[0-9a-f]{8}\.px$/.test(f))); const loose = (p) => [360, 768].filter((w) => shots(p, w).includes('baseline.png')).length;
const list = (n) => t.put('list.txt', `${Array.from({ length: n }, (_, i) => `${live}/${['home', 'one', 'two'][i] || `p${i}`}`).join('\n')}\n`);
const node = (...args) => { const c = spawn(process.execPath, args, { cwd: t.cwd, env: { ...process.env, STARDUST_DIRECT: '1' } }); let out = ''; for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { out += d; }); return new Promise((ok) => { c.on('close', (code) => ok({ code, out })); }); };
const crawl = (...args) => node('stardust/scripts/extract/crawl.mjs', '--url', `${live}/home`, '--concurrency', '1', '--wait', 'fast', ...args);
const hint = async (cmd) => Number((await node('stardust/scripts/replica/check-once.mjs', cmd, '--widths', '360,768,1024,1440,2560', ...(cmd === 'freeze' ? [] : ['--eds-host', t.page]), '--deadline-hint')).out.trim().split('\n').pop());
const many = () => { const s = JSON.parse(t.get('stardust/state.json')); return JSON.stringify({ ...s, pages: [...s.pages, ...Array.from({ length: 117 }, (_, i) => ({ slug: `x${i}`, url: `${live}/x${i}`, type: 'x', status: 'extracted' }))] }); };

const LINE = /if the site has more than 150 pages, give its whole list with --site-list/;
await t.check('the first part without the list: one line says what is missing; not where state.json is there already', async () => {
  const two = ['--pages', `${live}/one,${live}/two`]; let r = await crawl(...two, '--out', 'first/current'); assert.equal(r.code, 0, r.out); assert.match(r.out, LINE); r = await crawl(...two); assert.equal(r.code, 0, r.out); assert.doesNotMatch(r.out, LINE);
});
let small = 0; await t.check('a list of 150 pages: nothing is written down, no copies, no counts, the limits as ever', async () => {
  list(150); let r = await crawl('--pages', `${live}/one`, '--site-list', 'list.txt'); assert.equal(r.code, 0, r.out); assert.ok(!has(SIZE)); r = await t.freeze('--only', 'home,one'); assert.equal(r.code, 0, r.out);
  for (const p of ['home', 'one']) { assert.equal(packed(p), false); assert.equal(loose(p), 2); } assert.ok(!has('stardust/rollout/progress.json')); const was = t.get('stardust/state.json'); t.put('stardust/state.json', many()); small = await hint('freeze'); assert.equal(small, 21600); t.put('stardust/state.json', was);
});
await t.check('a list of 200: written down once by the crawl of the first part, and every job asks for the time of a large site', async () => {
  list(200); let r = await crawl('--pages', `${live}/two`, '--site-list', 'list.txt'); assert.equal(r.code, 0, r.out); assert.match(r.out, /the site has 200 pages \(list\.txt\)/); const size = JSON.parse(t.get(SIZE)); assert.equal(size.pages, 200); assert.equal(size.from, 'list.txt');
  const was = t.get('stardust/state.json'); t.put('stardust/state.json', many()); assert.ok(await hint('freeze') > small); t.put('stardust/state.json', was);
  t.put('short.txt', `${live}/one\n${live}/two\n`); r = await crawl('--pages-file', 'short.txt', '--skip-captured', 'stardust/state.json'); assert.equal(r.code, 0, r.out); assert.equal(JSON.parse(t.get(SIZE)).pages, 200, 'a part of the list makes it no smaller');
});
await t.check('the next freeze: the page it takes and those that were there have their copies, the home page keeps its pictures beside them, and the counts are of 200', async () => {
  const r = await t.freeze(); assert.equal(r.code, 0, r.out); for (const p of ['home', 'one', 'two']) assert.ok(packed(p), `${p}: ${shots(p, 360)}\n${r.out}`); assert.deepEqual([loose('home'), loose('one'), loose('two')], [2, 0, 0]);
  assert.deepEqual(JSON.parse(t.get('stardust/rollout/progress.json')).counts.captured, { pages: 3, pictures: 6, of: 200 }); assert.doesNotMatch(r.out, /on this machine alone/, 'no repository here');
});
await t.check('in a repository where a record is old and not committed: freeze says so in one line, and the check not again at once', async () => {
  const git = (...a) => spawnSync('git', a, { cwd: t.cwd }).status; assert.equal(git('init', '-q'), 0); const old = Date.now() / 1000 - 3600; utimesSync(join(t.cwd, 'stardust/replica/gates/all-360/one/baseline.json'), old, old);
  let r = await t.freeze(); assert.equal(r.code, 0, r.out); assert.equal((r.out.match(/^NOW: the live records of 3 page\(s\) are on this machine alone \(3 not committed; the oldest for 6\d min\)/gm) || []).length, 1, r.out); r = await t.run(); assert.equal(r.code, 0, r.out); assert.doesNotMatch(r.out, /on this machine alone/);
  for (const p of ['home', 'one', 'two']) t.put(`content/${p}.html`, `<main><div>${p}, again</div></main>`); utimesSync(join(t.cwd, 'stardust/.work/replica/records-told'), old, old); r = await t.run(); assert.equal(r.code, 0, r.out); assert.equal((r.out.match(/on this machine alone/g) || []).length, 1, r.out);
});
await t.check('a check on it: passes with the pictures from their copies, and counts of 200', async () => { const r = await t.run(); assert.equal(r.code, 0, r.out); assert.deepEqual(JSON.parse(t.get('stardust/rollout/progress.json')).counts.judged, { pages: 3, passed: 3, of: 200 }); assert.deepEqual([loose('one'), loose('two')], [0, 0]); });
await t.check('a freeze that began small: the list becomes known while it runs, by --pages-file, and the page that was ready before has its copies before the freeze ends', async () => {
  const { rmSync } = await import('node:fs'); for (const f of ['stardust/replica/gates', SIZE, 'stardust/rollout/progress.json']) rmSync(join(t.cwd, f), { recursive: true, force: true }); let ended = false; const run = t.freeze().then((r) => { ended = true; return r; });
  const ready = () => has('stardust/replica/gates/all-360/home/baseline.json') && has('stardust/replica/gates/all-768/home/baseline.json'); while (!ready() && !ended) await sleep(50); assert.ok(!ended); assert.ok(!packed('home')); t.put(SIZE, JSON.stringify({ pages: 200 }));
  const r = await run; assert.equal(r.code, 0, r.out); for (const p of ['home', 'one', 'two']) assert.ok(packed(p), p); assert.equal(JSON.parse(t.get('stardust/rollout/progress.json')).counts.captured.of, 200);
});
t.end();
