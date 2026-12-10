#!/usr/bin/env node
// skills/reskin/scripts/test/parity-source.test.mjs — the parity gate's source-capture helpers: spec and chrome-cache
// paths, the source-spec capture argv, exit-code → verdict, and replica script resolution. Run: node <this file>.
import assert from 'node:assert/strict';
import { specPath, chromeCachePath, captureArgs, exitToVerdict, resolveReplica } from '../parity/source.mjs';

let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

await check('specPath: <dir>/reskin/spec/<slug>-<width>.json', () => {
  assert.equal(specPath('stardust', 'home', 360), 'stardust/reskin/spec/home-360.json');
});

await check('chromeCachePath: where source-spec capture leaves the live chrome inventory', () => {
  assert.equal(chromeCachePath('home', 1440), 'stardust/replica/gates/home-1440/chrome-live.json');
});

await check('captureArgs: capture <url> --slug --widths --main --out', () => {
  assert.deepEqual(captureArgs({ url: 'https://x/', slug: 'home', widths: [1440, 360], main: 'main' }),
    ['capture', 'https://x/', '--slug', 'home', '--widths', '1440,360', '--main', 'main', '--out', 'stardust/reskin/spec']);
});

await check('captureArgs: --headed, overlay and locale pass through', () => {
  const a = captureArgs({ url: 'u', slug: 's', widths: [1440], headed: true, consent: '#ok', dismiss: '.x', locale: 'de-DE', noDismiss: false, dir: 'out' });
  assert.ok(a.includes('--headed'));
  assert.deepEqual(a.slice(a.indexOf('--consent'), a.indexOf('--consent') + 2), ['--consent', '#ok']);
  assert.deepEqual(a.slice(a.indexOf('--locale'), a.indexOf('--locale') + 2), ['--locale', 'de-DE']);
  assert.equal(a[a.indexOf('--out') + 1], 'out/reskin/spec');
});

await check('exitToVerdict: 0 → null, 3 → source blocked, 125 → usage, else capture failed', () => {
  assert.equal(exitToVerdict(0), null);
  assert.match(exitToVerdict(3).detail, /source blocked/);
  assert.equal(exitToVerdict(3).verdict, 'NOT-RUN');
  assert.match(exitToVerdict(125).detail, /usage/);
  assert.match(exitToVerdict(1).detail, /capture failed \(exit 1\)/);
});

await check('resolveReplica: finds source-spec.mjs in the plugin tree; null for a missing script', () => {
  assert.ok(resolveReplica('source-spec.mjs'));
  assert.equal(resolveReplica('no-such-script.mjs'), null);
});

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nall passed');
