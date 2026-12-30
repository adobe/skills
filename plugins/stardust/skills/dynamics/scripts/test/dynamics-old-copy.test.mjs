#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/**
 * The published host still gives an old copy of a code file: a feature that fails there for it only, and works there with the file of now, fails nothing; the row names
 * file and time. What fails there for another reason stays failed.   node test/dynamics-old-copy.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sayOld, untilOf } from '../old-copy.mjs';

let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 1800)}`); } };
check('when a copy runs out: max-age less age; no word about it = not known', () => {
  const now = Date.parse('2026-01-01T10:00:00Z'); assert.equal(untilOf({ 'cache-control': 'public, max-age=7200', age: '600' }, now), '2026-01-01T11:50:00.000Z'); assert.equal(untilOf({}, now), null); assert.equal(untilOf({ 'cache-control': 'max-age=60', age: '90' }, now), null);
  assert.equal(sayOld([{ file: 'blocks/a/a.js', until: '2026-01-01T11:50:00.000Z' }, { file: 'styles/b.css', until: null }]), 'the published host still gives an old copy of blocks/a/a.js (until 2026-01-01 11:50 UTC), styles/b.css (it does not say until when)');
});
try { createRequire(import.meta.url).resolve('playwright/package.json'); } catch { console.log('skip  the command (playwright not importable from the scripts dir)'); process.exit(failed ? 1 : 0); }

const servers = []; const host = (answer) => new Promise((ok) => { const s = createServer(answer); servers.push(s); s.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${s.address().port}`)); });
const send = (r, type, body, headers = {}) => { r.writeHead(200, { 'content-type': type, ...headers }); r.end(body); };
const NOW = "fetch(window.service + '/list').then((x) => x.json()).then(() => { document.querySelector('button').onclick = () => { document.querySelector('.w').textContent = 'open'; }; });";
const OLD = NOW.replace("textContent = 'open'", "textContent += ''"); let broken = false; let stale = true;
const service = await host((q, r) => send(r, 'application/json', '[1]', { 'access-control-allow-origin': '*' }));
const site = (live) => (q, r) => {
  if (q.url.startsWith('/blocks/a/a.js')) send(r, 'text/javascript', live && stale ? OLD : NOW, { 'cache-control': 'public, max-age=7200', age: '600' });
  else if (q.url === '/a') send(r, 'text/html', `<!doctype html><title>x</title>${live && broken ? '' : '<button>open</button>'}<p class="w">closed</p><script>window.service = '${service}';</script><script src="/blocks/a/a.js"></script>`);
  else { r.writeHead(404); r.end(); }
};
const [preview, live, source] = await Promise.all([host(site(false)), host(site(true)), host((q, r) => send(r, 'text/html', '<p>x</p>'))]);
const cwd = mkdtempSync(join(tmpdir(), 'old-copy-')); for (const d of ['blocks/a', 'stardust/dynamics', 'stardust/current/pages']) mkdirSync(join(cwd, d), { recursive: true });
writeFileSync(join(cwd, 'blocks/a/a.js'), NOW); writeFileSync(join(cwd, 'stardust/state.json'), JSON.stringify({ site: { originUrl: `${source}/` }, pages: [{ slug: 'a', url: `${source}/a` }] }));
writeFileSync(join(cwd, 'stardust/dynamics/parity.json'), JSON.stringify({ features: [{ id: 'list', feature: 'list', class: 'M', status: 'done', updates: { source: 'nobody', here: 'nobody' }, checks: [{ type: 'click-changes', path: '/a', trigger: 'button', watch: '.w' }], outside: [{ host: new URL(service).host, kind: 'data', page: null, noPage: 'looked at its pages', owner: 'allow the new address' }] }] }));
const run = () => new Promise((ok) => { const p = spawn(process.execPath, [fileURLToPath(new URL('../dynamics-check.mjs', import.meta.url)), '--origin', preview, '--live', live, '--require-operated'], { cwd, env: { ...process.env, STARDUST_DIRECT: '1' } }); let out = ''; p.stderr.on('data', (d) => { out += d; }); p.on('close', (code) => { let results = []; try { ({ results } = JSON.parse(readFileSync(join(cwd, 'stardust/qa/dynamics-report.json'), 'utf8'))); } catch { /* shown by the checks */ } ok({ code, out, results }); }); });
try {
  const a = await run();
  check('works on the preview, fails on the published host for an old copy only: the run is not held up, file and time are named', () => {
    assert.equal(a.code, 0, a.out); const r = a.results.find((x) => x.type === 'old-copy'); assert.ok(r, a.out); assert.equal(r.pass, true); assert.match(r.detail, /old copy of blocks\/a\/a\.js \(until \d{4}-\d\d-\d\d \d\d:\d\d UTC\)\. With the files of now this works there as on the preview: list \(click-changes\)/); assert.equal(r.old[0].file, 'blocks/a/a.js');
  });
  broken = true; const b = await run();
  check('an old copy that is not the reason: the feature stays failed there', () => { assert.equal(b.code, 1, b.out); assert.ok(!b.results.some((x) => x.type === 'old-copy')); assert.ok(b.results.some((x) => !x.pass && /\(live 1\)/.test(x.type)), b.out); });
  stale = false; const c = await run();
  check('no old copy there: failed as before, nothing is used a third time', () => { assert.equal(c.code, 1); assert.doesNotMatch(c.out, /old copy/); });
} finally { for (const s of servers) { s.closeAllConnections(); s.close(); } rmSync(cwd, { recursive: true, force: true }); }
console.log(failed ? `\ndynamics-old-copy: ${failed} check(s) failed` : '\ndynamics-old-copy: all checks passed'); process.exit(failed ? 1 : 0);
