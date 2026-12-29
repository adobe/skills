#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/** What was compared by hand, and what of it still counts. A made-up build, no browser.   node test/by-hand.test.mjs */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { changedIn, checkStarts, codeNow, handLine, rulesOf, wasSaid } from '../by-hand.mjs';
import { byHandLine } from '../check-once.mjs';

const home = process.cwd(); const cwd = mkdtempSync(join(tmpdir(), 'by-hand-')); process.chdir(cwd); const FILE = 'stardust/replica/gates/check/by-hand.json';
const put = (f, t) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, t); }; const sheet = (more = '') => `a{color:red}\n.button{padding:1px;${more}}\n@media (width>=900px){.button{padding:2px}}\n`;
const hand = (...args) => { const r = spawnSync(process.execPath, [fileURLToPath(new URL('../by-hand.mjs', import.meta.url)), ...args], { encoding: 'utf8' }); return { code: r.status, out: (r.stdout + r.stderr).trim() }; };
const NEVER = 'by hand, fails nothing: not compared yet: pointer, hover, keyboard focus, links that open a new tab, swipes, forms and dialogs at 1440 and 360 · enter it with by-hand.mjs --did';
try {
  assert.equal(hand('--did', 'focus', '--widths', '360').code, 1, 'no code here');
  put('blocks/header/header.css', '.header{}'); put('blocks/form/form.js', '1'); put('styles/styles.css', sheet()); put('scripts/scripts.js', '1');
  // nothing, an empty answer, one that cannot be read, one about code nobody kept: never done
  assert.equal(hand().out, NEVER); for (const t of ['', '{}', '{"said":"x","compared":{}}', '{"compared":{"focus":{"1440":{"at":"x"},"360":{"code":"gone"}}}}', '{"compared":{"focus":true},"codes":[]}', '{"compared":{"focus":{"360":{"code":"a"}}},"codes":{"a":{}}}']) { put(FILE, t); assert.equal(hand().out, NEVER, t); }
  rmSync(FILE); for (const a of [['--did', ''], ['--did'], ['--did', 'focus'], ['--widths', '360'], ['--did', 'ring', '--widths', '360'], ['--did', 'focus', '--widths', '768'], ['--did', 'focus', '--widths', '360', '--only', 'blocks/none'], ['--did', 'focus', '--widths', '360', '--only', 'blocks/form'], ['done']]) { const r = hand(...a); assert.equal(r.code, 1, a.join(' ')); assert.match(r.out, /Nothing was entered|without --only/); }
  assert.equal(hand().out, NEVER);

  // an entry counts for the code of the last check, not for what was repaired between it and the entry
  checkStarts(true); assert.equal(wasSaid(), true); assert.equal(hand().out, NEVER); put('blocks/form/form.js', '2');
  let r = hand('--did', 'focus,tabs', '--widths', '1440,360'); assert.equal(r.code, 0); assert.match(r.out, /look again, only at what changed since: blocks\/form \[keyboard focus, links that open a new tab at 1440 and 360\] · not compared yet: pointer, hover, swipes/); assert.doesNotMatch(r.out, /: compared/);
  // the next check has the repaired code; only that block is looked at again, at one width
  checkStarts(); assert.equal(wasSaid(), true, 'said once'); r = hand('--did', 'focus', '--widths', '1440', '--only', 'blocks/form'); assert.match(r.out, /^by hand, fails nothing: compared: keyboard focus at 1440 · look again, only at what changed since: blocks\/form \[keyboard focus at 360; links that open a new tab at 1440 and 360\]/, r.out);
  hand('--did', 'pointer,hover,focus,tabs,forms', '--widths', '1440,360'); assert.equal(hand().out, 'by hand, fails nothing: compared: pointer, hover, keyboard focus, links that open a new tab, swipes, forms and dialogs at 1440 and 360');
  // a sheet of the whole site: the rules that differ, not all of it
  put('styles/styles.css', sheet('cursor:pointer')); assert.match(hand().out, /changed since: styles\/styles\.css \(\.button\) \[pointer, hover, keyboard focus, links that open a new tab, swipes, forms and dialogs at 1440 and 360\] · enter it/); assert.doesNotMatch(hand().out, /blocks\/|: compared/);
  put('styles/styles.css', sheet()); assert.match(hand().out, /: compared: pointer/, 'put back: as it was compared'); put('blocks/new/new.css', '.new{}'); assert.match(hand().out, /changed since: blocks\/new \[/); rmSync('blocks/new', { recursive: true }); assert.doesNotMatch(hand().out, /look again/);
  // what is kept: the code of the entries and of the last check, no other
  const kept = JSON.parse(readFileSync(FILE, 'utf8')); assert.equal(Object.keys(kept.codes).length, 1); assert.ok(kept.said && kept.compared.focus[360].at);
  // rules: the condition belongs to them, and their order counts
  const of = (css) => ({ s: { sum: css, rules: rulesOf(css) } }); assert.deepEqual(changedIn(of('a{x:1}b{x:1}'), of('b{x:1}a{x:1}')), ['s']); assert.deepEqual(changedIn(of('a{x:1}b{x:1}'), of('b{x:1}a{x:1}c{x:1}')), ['s (c, and the order of its rules)']); assert.deepEqual(changedIn(of(sheet()), of(sheet().replace('2px', '3px'))), ['s (@media (width>=900px) .button)']);
  assert.deepEqual(changedIn(of('a{x:1}'), of('')), ['s (a)']); assert.deepEqual(changedIn(codeNow(), codeNow()), []); assert.equal(handLine(null, {}), NEVER);
  assert.match(byHandLine, /by-hand\.mjs --did/);
  console.log('by-hand: all checks passed');
} finally { process.chdir(home); rmSync(cwd, { recursive: true, force: true }); }
