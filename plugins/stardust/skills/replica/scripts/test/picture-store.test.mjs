#!/usr/bin/env node
/* eslint-disable no-console, max-len, no-await-in-loop */
/**
 * picture-store.mjs: the small live pictures of a large site on refs of the git server, with a real git and a server beside it. Nothing of them in the branch or in a clone; a refused push loses
 * nothing; a new machine finds them, also without a list; a full disk gives up only what was sent; two at once; a reader with the address alone.   Run: node picture-store.test.mjs
 */
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LISTS, LOW, PER, fetch, groupsOf, recover, send, sent, sentIn } from '../picture-store.mjs';
import { hasPicture, packed } from '../live-pictures.mjs';

let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${String(e.stack).slice(0, 900)}`); } };
const top = realpathSync(mkdtempSync(join(tmpdir(), 'picture-store-'))); const server = join(top, 'server.git'); const G = 'stardust/replica/gates'; process.env.STARDUST_PUSH_PAUSE_MS = '20'; process.env.STARDUST_FREE_BYTES = '50000000000';
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); const refs = () => git(server, 'for-each-ref', '--format=%(refname)', 'refs/stardust').split('\n').filter(Boolean);
const AT = '2027-01-01T01:00:00.000Z'; const load = (at) => createHash('sha1').update(at).digest('hex').slice(0, 8); const px = (slug, w = 360, at = AT) => `${G}/all-${w}/${slug}/baseline.${load(at)}.px`; const shot = (slug, n, at = AT) => `${G}/all-360/${slug}/actions/${n}.${load(at)}.px`;
// a whole copy by its head, as live-pictures.mjs looks at it; what is in it does not matter here
const bytes = (n) => { const b = randomBytes(n); b.write('SDPX1'); b.writeUInt32LE(n, 5 + 16); return b; }; const put = (f, data, old = 0) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, data); if (old) { const t = Date.now() / 1000 - old * 60; utimesSync(f, t, t); } };
const page = (slug, { old = 0, at = AT } = {}) => { for (const w of [360, 1440]) { put(px(slug, w, at), bytes(3000), old); put(`${G}/all-${w}/${slug}/baseline.json`, JSON.stringify({ capturedAt: at, slug })); put(`${G}/all-${w}/${slug}/live-snapshot.json`, '{"text":"words"}'); } put(shot(slug, '1-2', at), bytes(900), old); put(`${G}/all-360/${slug}/actions/record.json`, JSON.stringify({ at })); };
const lists = () => (existsSync(LISTS) ? readdirSync(LISTS) : []); const hook = (body) => { const f = join(server, 'hooks/pre-receive'); if (body === null) rmSync(f, { force: true }); else { writeFileSync(f, `#!/bin/sh\n${body}\n`); chmodSync(f, 0o755); } };
const work = () => readdirSync('stardust/.work/replica'); const other = (code, cwd = process.cwd()) => new Promise((ok) => { execFile(process.execPath, ['--input-type=module', '-e', `import * as S from ${JSON.stringify(new URL('../picture-store.mjs', import.meta.url).href)}; ${code}`], { cwd, env: process.env }, (e, out, err) => ok(e ? `failed: ${err}` : out.trim())); });
try {
  git(top, 'init', '-q', '--bare', '-b', 'main', server); git(server, 'config', 'uploadpack.allowFilter', 'true'); const run = join(top, 'run'); mkdirSync(run); process.chdir(run);
  await check('groups: at most 25 pages and 100 MB, a page stays together, one that is larger goes alone', () => {
    const f = (p, n, size) => Array.from({ length: n }, (_, i) => ({ page: p, file: `${p}/${i}`, size })); assert.deepEqual(groupsOf(Array.from({ length: 60 }, (_, i) => f(`p${i}`, 2, 1e6)).flat()).map((g) => g.pages), [25, 25, 10]);
    assert.deepEqual(groupsOf([...f('a', 2, 30e6), ...f('b', 4, 50e6), ...f('c', 1, 10e6)]).map((g) => [g.pages, g.files.length]), [[1, 2], [1, 4], [1, 1]]); assert.deepEqual(groupsOf([]), []);
  });
  page('home'); await check('no repository, or none with a server: nothing is done and nothing said', async () => { assert.equal(await send({ all: true }), null); git(run, 'init', '-q', '-b', 'main'); assert.equal(await send({ all: true }), null); assert.equal(await recover(), 0); });
  git(run, 'remote', 'add', 'origin', `file://${server}`); mkdirSync('stardust', { recursive: true }); writeFileSync('stardust/.gitignore', readFileSync(fileURLToPath(new URL('../../../stardust/reference/stardust.gitignore', import.meta.url)))); const config = readFileSync('.git/config', 'utf8');
  await check('few pages that are new wait; from 25 on, or once one is ten minutes old, they are sent', async () => {
    assert.equal(await send({ due: true }), null); assert.deepEqual(refs(), []); page('home', { old: 11 }); assert.deepEqual(await send({ due: true }), { groups: 1, files: 3, gone: 0 }); assert.equal(refs().length, 1);
    for (let i = 1; i < PER; i += 1) page(`p${i}`); assert.equal(await send({ due: true }), null); page('p25'); assert.equal((await send({ due: true })).groups, 1); assert.equal(refs().length, 2); assert.equal(await send({ all: true }), null, 'nothing twice');
  });
  await check('looked at every two minutes, not after every page', async () => { page('p26', { old: 11 }); const at = Date.now(); assert.equal(await send({ now: at + 60000 }), null); assert.equal((await send({ now: at + 121000 })).groups, 1); });
  await check('the project\'s repository has none of it: no object, no setting, no index; its branch gets the lists and the data, no picture', () => {
    assert.equal(readFileSync('.git/config', 'utf8'), config); assert.match(git(run, 'count-objects'), /^0 objects/); assert.ok(!existsSync('.git/index')); assert.deepEqual(work(), []);
    git(run, 'add', '-A'); const files = git(run, 'ls-files').split('\n'); assert.ok(!files.some((f) => f.endsWith('.px'))); assert.equal(files.filter((f) => f.startsWith(LISTS)).length, 3); git(run, 'commit', '-qm', 'x'); git(run, 'push', '-q', 'origin', 'main');
  });
  await check('a push that is refused three times: the reason in git\'s words, no list, every picture still here, also on a full disk; the next time it goes', async () => {
    page('late', { old: 11 }); hook('echo x >> "$GIT_DIR/../tries"; echo "no room for you" >&2; exit 1'); const was = lists().length; process.env.STARDUST_FREE_BYTES = String(LOW - 1); const keep = [px('late'), px('late', 1440), shot('late', '1-2')]; for (const f of keep) { const t = Date.now() / 1000 - 9e5; utimesSync(f, t, t); }
    const r = await send({ due: true }); process.env.STARDUST_FREE_BYTES = '50000000000'; assert.match(r.why, /no room for you/); assert.match(r.why, /failed to push/); assert.equal(readFileSync(join(top, 'tries'), 'utf8').length, 6, 'three tries'); assert.equal(lists().length, was); for (const f of keep) assert.ok(existsSync(f), f); assert.deepEqual(work(), []);
    rmSync(join(top, 'tries')); hook('if [ -e "$GIT_DIR/../tries" ]; then exit 0; fi; echo x > "$GIT_DIR/../tries"; exit 1'); assert.equal((await send({ due: true })).groups, 1, 'refused once, taken at the second try'); hook(null); assert.equal(lists().length, was + 1);
  });
  await check('an address with the sign-in in it: no text has it, neither of a push nor of a look, and no command line', async () => {
    const was = git(run, 'remote', 'get-url', 'origin'); git(run, 'remote', 'set-url', 'origin', 'http://name:s3cr3t-t0ken@127.0.0.1:9/a.git'); page('told', { old: 11 }); const args = join(top, 'args'); process.env.GIT_TRACE = args; const r = await send({ due: true }); await assert.rejects(recover(), (e) => { assert.doesNotMatch(e.message, /s3cr3t|name:/); assert.match(e.message, /127\.0\.0\.1/); return true; }); delete process.env.GIT_TRACE;
    assert.match(r.why, /127\.0\.0\.1/); assert.doesNotMatch(r.why, /s3cr3t|name:/); const ours = readFileSync(args, 'utf8').split('\n').filter((l) => /built-in: git .*(push|ls-remote|fetch)/.test(l)); assert.ok(ours.length >= 4); assert.ok(!ours.some((l) => l.includes('s3cr3t')), ours.find((l) => l.includes('s3cr3t'))); git(run, 'remote', 'set-url', 'origin', was); assert.equal((await send({ due: true })).files, 3);
  });
  await check('a full disk: what was sent goes, the oldest first and no more than is needed; it still counts as there, and comes back with its group', async () => {
    const t = Date.now() / 1000 - 2e6; utimesSync(px('p3'), t, t); page('new'); process.env.STARDUST_FREE_BYTES = String(LOW - 2000); const before = readFileSync(px('p3')); const r = await send({ due: true }); process.env.STARDUST_FREE_BYTES = '50000000000'; assert.deepEqual(r, { groups: 0, files: 0, gone: 1 }); assert.ok(!existsSync(px('p3'))); assert.ok(existsSync(px('new')));
    const png = join(G, 'all-360/p3/baseline.png'); assert.ok(hasPicture(png)); assert.ok(packed(join(G, 'all-360/p3'))); rmSync(px('p4')); await fetch([px('p3')]); assert.deepEqual(readFileSync(px('p3')), before); assert.ok(existsSync(px('p4')), 'its group came with it');
    writeFileSync(join(G, 'all-360/p3/baseline.json'), JSON.stringify({ capturedAt: '2027-01-02T00:00:00.000Z' })); assert.equal(hasPicture(png), false, 'a picture of an older load is none'); writeFileSync(join(G, 'all-360/p3/baseline.json'), JSON.stringify({ capturedAt: AT, slug: 'p3' }));
  });
  await check('four processes at once: every picture is sent once; two that need the same group both get it', async () => {
    for (let i = 0; i < 30; i += 1) page(`q${i}`); const was = sent().size; const r = await Promise.all([1, 2, 3, 4].map(() => other('const r = await S.send({ all: true }); console.log(r ? r.files : 0);'))); assert.equal(r.reduce((s, x) => s + Number(x), 0), 93, r.join(' | ')); assert.ok(sent().size > was); assert.deepEqual(work(), []);
    for (const q of ['q1', 'q2']) rmSync(px(q)); const g = await Promise.all(['q1', 'q2', 'q1'].map((q) => other(`await S.fetch(['${px(q)}']); console.log('ok');`))); assert.deepEqual(g, ['ok', 'ok', 'ok']); assert.ok(existsSync(px('q1')) && existsSync(px('q2')));
  });
  await check('a lock of a process that is gone holds nobody up', async () => { page('after'); writeFileSync('stardust/.work/replica/pictures-sending', '999999'); put('stardust/.work/replica/pictures-999999-abc.git/big', 'x'); assert.equal((await send({ all: true })).files, 3); assert.deepEqual(work(), []); });
  const clone = join(top, 'clone'); await check('a new machine: a clone has no picture; the lists of the branch, and what was sent after the last commit, with its data, are here after one look', async () => {
    git(top, 'clone', '-q', '--depth', '1', `file://${server}`, clone); process.chdir(clone); assert.match(git(clone, 'count-objects', '-v'), /size-pack: \d{1,3}$/m); assert.ok(hasPicture(join(G, 'all-360/p3/baseline.png')), 'by the list in the branch'); assert.equal(hasPicture(join(G, 'all-360/q7/baseline.png')), false);
    put(`${G}/all-360/q8/baseline.json`, '{"capturedAt":"2027-01-03T00:00:00.000Z"}'); assert.ok(await recover() > 0); assert.equal(await recover(), 0); for (const f of ['all-360/q7/baseline.png', 'all-1440/q7/baseline.png', 'all-360/q7/actions/1-2.png']) assert.ok(hasPicture(join(G, f)), f);
    assert.equal(JSON.parse(readFileSync(join(G, 'all-360/q7/baseline.json'))).slug, 'q7'); assert.ok(existsSync(join(G, 'all-360/q7/live-snapshot.json'))); assert.match(readFileSync(join(G, 'all-360/q8/baseline.json'), 'utf8'), /01-03/, 'a folder that has its data keeps it'); await fetch([px('q7')]); assert.deepEqual(readFileSync(px('q7')), readFileSync(join(run, px('q7'))));
  });
  await check('a folder taken away on purpose does not come back by itself', async () => { rmSync(join(G, 'all-360/q9'), { recursive: true }); assert.equal(await recover(), 0); assert.ok(!existsSync(join(G, 'all-360/q9'))); });
  await check('a group that is not on the server any more: said, and nothing else is hurt', async () => { const f = px('late'); const { ref } = sent().get(dirname(f)).get(f.split('/').pop()); git(server, 'update-ref', '-d', ref); rmSync(f, { force: true }); await assert.rejects(fetch([f]), /couldn't find remote ref|not our ref/); assert.ok(!existsSync(f)); assert.deepEqual(work(), []); });
  await check('a reader with the address alone: the pictures and records of the pages named, in a folder', async () => {
    process.chdir(top); const out = execFileSync(process.execPath, [fileURLToPath(new URL('../live-pictures.mjs', import.meta.url)), 'from', `file://${server}`, 'reader', 'q7', 'after'], { encoding: 'utf8' }); assert.match(out, /: 6 picture\(s\) brought/); process.chdir(join(top, 'reader')); assert.ok(existsSync(px('q7')) && existsSync(shot('after', '1-2')) && !existsSync(px('q8'))); assert.ok(sentIn(join(G, 'all-360/q8')).length);
  });
} finally { process.chdir(tmpdir()); rmSync(top, { recursive: true, force: true }); }
console.log(failed ? `\npicture-store: ${failed} check(s) failed` : '\npicture-store: all checks passed'); process.exitCode = failed ? 1 : 0;
