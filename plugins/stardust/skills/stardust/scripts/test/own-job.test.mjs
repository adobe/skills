#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/** own-job.mjs: the long commands start as a job of run-bg.mjs or not at all, and the command they print works as it stands. No browser.   node test/own-job.test.mjs */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILLS = join(dirname(fileURLToPath(import.meta.url)), '../../..'); const cwd = mkdtempSync(join(tmpdir(), 'own-job-')); let failed = 0;
const check = async (n, f) => { try { await f(); console.log(`✓ ${n}`); } catch (e) { failed += 1; console.log(`✗ ${n}\n  ${String(e.message).slice(0, 1500)}`); } };
for (const k of ['replica', 'stardust', 'dynamics', 'extract', 'diff', 'deploy', 'rollout']) cpSync(join(SKILLS, k, 'scripts'), join(cwd, 'stardust/scripts', k), { recursive: true, filter: (f) => !/\/test$/.test(f) });
const env = { ...process.env }; delete env.STARDUST_DIRECT; delete env.STARDUST_JOB;
const sh = (line, more = {}) => { const r = spawnSync('sh', ['-c', line], { cwd, encoding: 'utf8', env: { ...env, ...more } }); return { code: r.status, out: r.stdout, all: r.stdout + r.stderr }; };
writeFileSync(join(cwd, 'stardust/state.json'), JSON.stringify({ pages: ['a', 'b'].map((slug) => ({ slug, url: `http://127.0.0.1:9/${slug}` })) }));
const S = 'node stardust/scripts'; const HOST = 'http://127.0.0.1:9';
await check('freeze, a check of all pages or of several, recheck of all, the feature check, a large crawl: not started, exit 64, the whole command to use', () => {
  for (const [name, line] of [['freeze', `${S}/replica/check-once.mjs freeze --only a`], ['check', `${S}/replica/check-once.mjs --eds-host ${HOST}`], ['check', `${S}/replica/check-once.mjs --only a,b --eds-host ${HOST}`], ['recheck', `${S}/replica/check-once.mjs recheck`], ['features', `${S}/dynamics/dynamics-check.mjs --origin ${HOST} --require-operated`], ['crawl', `${S}/extract/crawl.mjs --url ${HOST}/ --max 60`]]) {
    const r = sh(line); assert.equal(r.code, 64, `${line}: ${r.all}`); assert.match(r.out, /^NOT STARTED, nothing was done/); assert.ok(r.out.includes(`\n  node stardust/scripts/replica/run-bg.mjs start --name ${name} -- ${line}\n`), r.out); assert.ok(r.out.includes(`node stardust/scripts/replica/run-bg.mjs wait ${name}\n`)); assert.deepEqual(readdirSync(join(cwd, 'stardust/replica')), ['printed.jsonl'], 'it wrote something'); // the count of what it printed
  }
});
await check('one page, a small crawl, --help and STARDUST_DIRECT=1 start as ever', () => {
  for (const [line, more] of [[`${S}/replica/check-once.mjs --only a --eds-host ${HOST}`], [`${S}/replica/check-once.mjs --help`], [`${S}/dynamics/dynamics-check.mjs --origin ${HOST} --parity none.json`], [`${S}/dynamics/dynamics-check.mjs --help`], [`${S}/replica/check-once.mjs --only a,b --eds-host ${HOST}`, { STARDUST_DIRECT: '1' }]]) { const r = sh(line, more); assert.notEqual(r.code, 64, line); assert.doesNotMatch(r.out, /NOT STARTED/); }
});
await check('the printed command works as it stands, words with blanks and quotes too, and the job knows that it is one', () => {
  mkdirSync(join(cwd, 'my tools'), { recursive: true }); writeFileSync(join(cwd, 'my tools/long.mjs'), "const j = await import('../stardust/scripts/stardust/own-job.mjs'); if (j.notHere('long')) process.exit(j.NOT_STARTED_EXIT); console.log(`PASS ${process.env.STARDUST_JOB} ${JSON.stringify(process.argv.slice(2))}`);\n");
  const r = sh("node 'my tools/long.mjs' --note \"it's a b\" '$HOME' ''"); assert.equal(r.code, 64, r.all); const line = r.out.split('\n')[1].trim(); assert.equal(sh(line).code, 0); const w = sh('node stardust/scripts/replica/run-bg.mjs wait --max 20 long'); assert.equal(w.code, 0, w.all); assert.ok(w.out.includes('PASS long ["--note","it\'s a b","$HOME",""]'), w.out);
});
await check('where run-bg.mjs is not beside the scripts nothing is refused', () => { rmSync(join(cwd, 'stardust/scripts/replica/run-bg.mjs')); const r = sh(`${S}/extract/crawl.mjs --url not-a-url --max 60`); assert.notEqual(r.code, 64, r.all); });
rmSync(cwd, { recursive: true, force: true }); console.log(failed ? `\n${failed} failing` : '\nown-job: all checks passed'); process.exit(failed ? 1 : 0);
