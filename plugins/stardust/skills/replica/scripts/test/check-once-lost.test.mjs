#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, with a real Chrome: a picture of our page that the machine lost is taken once more, alone. Lost again, the page is not judged:
 * it does not pass and no round is used; lost in the next check too, with the page unchanged, it is a failed round. A page whose own script never ends does not pass either, and is named.
 *   node test/check-once-lost.test.mjs
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readlinkSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { siteFixture } from './lib/check-fixture.mjs';

const CSS = 'body{margin:0;font:16px/24px sans-serif;color:#222}main{height:700px;background:#e8eef7}\n';
const body = (p, side) => `<main><h1>Page ${p}</h1><p>One line of text.</p></main>${p === 'busy' && side === 'build' ? '<script>addEventListener("load", () => setTimeout(() => { for (;;); }, 50));</script>' : ''}`;
const t = await siteFixture('check-once-lost', { slugs: ['once', 'twice', 'busy'], css: CSS, body, env: { STARDUST_STILL_LIMIT_MS: '30000' } });
if (!t) process.exit(0);
t.put('blocks/card/card.css', '.card { color: red; }\n');
// the picture of `once` hangs the first time, that of `twice` as long as the file `lose` is there: as on a machine that has no time for it
const SHOT = 'stardust/scripts/replica/stitch-shot.mjs'; const start = '  main().catch((e) => {'; const shot = t.get(SHOT); assert.equal(shot.split(start).length, 2);
t.put(SHOT, shot.replace(start, `  { const fs = await import('node:fs'); const once = /\\/once$/.test(process.argv[2]) && !fs.existsSync('lost-once'); if (once) fs.writeFileSync('lost-once', '');
    if (process.argv.includes('--still') && (once || (/\\/twice$/.test(process.argv[2]) && fs.existsSync('lose')))) await new Promise((r) => { setTimeout(r, 1e6); }); }\n${start}`));
const freeze = await t.freeze(); assert.equal(freeze.code, 0, freeze.out); rmSync(join(t.cwd, 'lost-once'), { force: true }); t.put('lose', ''); let r;

await t.check('lost once: taken again, alone, and judged as always', async () => {
  r = await t.run(); assert.equal(r.code, 2, r.out); assert.equal(t.record('once').pass, true, r.out); assert.ok(t.steps('pictures lost').some((x) => x.slug === 'once'), r.out);
  assert.deepEqual(t.steps('picture').filter((x) => x.slug === 'once').map((x) => !!x.alone), [false, true]);
});
await t.check('lost twice: not judged, no round, not passed; the next check judges it', async () => {
  const x = t.record('twice'); assert.equal(x.pass, false); assert.ok(x.lost); assert.match(x.error, /^not judged: its picture was not done in time, twice/); assert.ok(!x.fails, JSON.stringify(x)); assert.equal(t.file('twice').rounds, 0);
  assert.match(r.out, /^twice — 360: not judged/m); assert.doesNotMatch(r.out, /✗ twice/); assert.equal(t.steps('second look').length, 0);
  const again = await t.run('--only', 'twice'); assert.equal(again.code, 2, again.out); assert.equal(t.record('twice').fails, 1, 'unchanged and lost once more: a round'); assert.match(again.out, /✗ twice — 360: its picture was not done in time in 2 checks in a row/);
  t.put('content/twice.html', '<main><div>twice, edited</div></main>'); const edited = await t.run('--only', 'twice'); assert.equal(t.record('twice').fails, 1, edited.out); assert.ok(t.record('twice').lost, 'changed: the count starts again');
  rmSync(join(t.cwd, 'lose')); const n = await t.run('--only', 'twice'); assert.equal(n.code, 0, n.out); assert.equal(t.record('twice').pass, true, n.out);
});
await t.check('a script of our page that never ends: it does not pass, and the page is named', async () => {
  assert.equal(t.record('busy').pass, false, r.out); assert.match(r.out, /busy — [^\n]*(not judged|not read|not done|never ends|answer)/, r.out);
});
await t.check('no browser of these pages is left when their picture is given up', () => {
  const said = (cmd, ...a) => { try { return execFileSync(cmd, a, { encoding: 'utf8' }); } catch (e) { return e.stdout || ''; } }; const cwd = (p) => (process.platform === 'linux' ? (() => { try { return readlinkSync(`/proc/${p}/cwd`); } catch { return ''; } })() : (/^n(.*)$/m.exec(said('lsof', '-a', '-p', p, '-d', 'cwd', '-Fn')) || [])[1] || '');
  const left = said('ps', '-A', '-o', 'pid=,ppid=,command=').split('\n').map((l) => /^\s*(\d+)\s+1\s.*--headless/.exec(l)).filter(Boolean).map((m) => m[1]).filter((p) => basename(cwd(p)) === basename(t.cwd)); for (const p of left) process.kill(Number(p), 'SIGKILL'); assert.deepEqual(left, []);
});
t.end();
