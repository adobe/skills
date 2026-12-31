#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, with a real Chrome: a check names the repaired pages it leaves out, and says how to stop it and what judges them. Typed as it is
 * said, in the background as in a run: the check ends while it judges others, and those pages are judged at once. Nothing is held by the stopped one.
 *   node test/check-once-aside-stop.test.mjs
 */
import assert from 'node:assert/strict';
import { execFile, execSync } from 'node:child_process';
import { siteFixture } from './lib/check-fixture.mjs';

const CSS = 'body{margin:0;font:16px/24px sans-serif;color:#222}main{height:900px;background:#e8eef7}\n'; const REST = ['one', 'two', 'three', 'four']; const ALL = ['index', ...REST, 'open', 'bad', 'worse'];
const wrong = new Map(); const t = await siteFixture('check-once-aside-stop', { slugs: ALL, width: 1440, css: CSS, code: { 'blocks/card/card.css': '.card { color: red; }\n' }, body: (p, side) => `<main${side === 'build' && wrong.has(p) ? ` style="height:${wrong.get(p)}px"` : ''}><h1>Page ${p}</h1><p>Words of ${p}.</p></main>` });
if (!t) process.exit(0);
const edit = (slugs, what) => { for (const p of slugs) t.put(`content/${p}.html`, `<main><div>${p}, ${what}</div></main>`); }; const rounds = (slugs) => slugs.map((p) => `${p} ${t.record(p).pass} ${t.record(p).fails || 0}`);
const type = (line) => new Promise((ok) => { execFile('/bin/sh', ['-c', line], { cwd: t.cwd, env: { ...process.env, STARDUST_SERVED_WAIT_MS: '0', STARDUST_DIRECT: '1' }, maxBuffer: 1e7 }, (e, out, err) => ok(out + err)); });
const BG = 'node stardust/scripts/replica/run-bg.mjs'; const until = async (what, ms = 60000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((ok) => { setTimeout(ok, 50); })) { const x = what(); if (x) return x; } return null; };

assert.equal((await t.freeze()).code, 0); let r; let said;
for (const n of [1, 2, 3]) { for (const p of ['bad', 'worse', ...(n === 3 ? ['open'] : [])]) { wrong.set(p, 960 + 10 * n); edit([p], n); } r = await t.run(); }
assert.deepEqual(rounds(ALL), ['index true 0', ...REST.map((p) => `${p} true 0`), 'open false 1', 'bad false 3', 'worse false 3'], r.out);
await t.check('the next check names both, and the first wait shows it', async () => {
  wrong.delete('bad'); wrong.delete('worse'); edit(['bad', 'worse'], 'repaired'); edit(REST, 'changed'); await type(`${BG} start --name all -- node stardust/scripts/replica/check-once.mjs --eds-host ${t.page} --no-detail --widths 1440`); const out = await type(`${BG} wait all`);
  said = out.trim().split('\n').pop().trim(); assert.match(said, /^NOW: 2 repaired page\(s\) NOT judged by this check: bad, worse\./, out);
});
await t.check('stopped as the line says while it judges others, and the line\'s own command: both are judged at once, nothing is held', async () => {
  const held = await until(() => REST.filter((p) => t.file(p).pending)); assert.ok(held && held.length, 'it is stopped while it judges others'); const [, kill] = said.match(/\((kill \d+)\)/); const [, again] = said.match(/, then: (node .*)$/);
  await type(kill); const at = Date.now(); const start = await type(again); const name = again.match(/--name (\S+)/)[1]; const out = await type(`${BG} wait ${name}`); const log = await type(`${BG} log ${name}`);
  assert.doesNotMatch(start + log, /in work:|keeps its last check|set aside after/, log); assert.deepEqual(['bad', 'worse'].map((p) => [t.record(p).pass, t.file(p).again]), [[true, true], [true, true]], `${start}\n${out}\n${log}`); assert.deepEqual(rounds(['open']), ['open false 1'], 'no round of another page is lost'); assert.ok(REST.every((p) => !t.record(p).fails)); console.log(`  judged ${((Date.now() - at) / 1000).toFixed(1)} s after the stop`);
  assert.throws(() => execSync(`ps -p ${kill.slice(5)}`, { stdio: 'ignore' }), 'the stopped check is gone');
});
await t.check('the check after it judges the ones that were held: they pass, and the open one still has the rounds it had', async () => {
  r = await t.run(); assert.deepEqual(rounds(ALL), ALL.map((p) => (p === 'open' ? 'open false 1' : `${p} true 0`)), r.out); assert.ok(ALL.every((p) => !t.file(p).pending), r.out);
});
await type(`${BG} clean --all`); t.end();
