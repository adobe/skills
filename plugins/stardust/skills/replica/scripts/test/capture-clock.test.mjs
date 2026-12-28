#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * skills/replica/scripts/test/capture-clock.test.mjs — capture-clock.mjs. Pure (no browser): the script runs in a context of node's vm.
 *   node test/capture-clock.test.mjs
 */
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { clockArg, clockNow, clockOf, clockScript, clockZone } from '../capture-clock.mjs';

let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message}`); } };
const AT = '2026-05-04T17:05:00.000Z'; const page = (origin, code, clock = { at: AT, zone: 'UTC' }) => { const c = vm.createContext({}); vm.runInContext(`var window = globalThis; window.location = { origin: ${JSON.stringify(origin)} }; ${clockScript(clock, 'https://www.a.test/x?y')}`, c); return vm.runInContext(code, c); };
const near = (ms) => assert.ok(ms - Date.parse(AT) >= 0 && ms - Date.parse(AT) < 5000, new Date(ms).toISOString());

check('an argument and back; what is no moment or no time zone is refused', () => {
  assert.deepEqual(clockOf(clockArg({ at: AT, zone: 'Europe/London' })), { at: AT, zone: 'Europe/London' }); assert.deepEqual(clockOf(AT), { at: AT, zone: 'UTC' });
  for (const x of [null, '', 'today', '17:05', `${AT}@Nowhere/Else`, '2026-99-99T00:00@UTC']) assert.equal(clockOf(x), null, String(x)); assert.equal(clockArg(null), null); assert.equal(clockArg({}), null);
});
check('Date starts at the moment, in each way it is asked for, and runs on', () => {
  near(page('https://www.a.test', 'Date.now()')); near(page('https://www.a.test', 'new Date().getTime()')); near(page('https://www.a.test', 'Date.parse(Date())') + 999);
  const [a, b] = page('https://www.a.test', 'const a = Date.now(); let b = a; const end = 5e8; for (let i = 0; i < end && b === a; i += 1) b = Date.now(); [a, b]'); assert.ok(b > a);
});
check('a date that is given stays; Date is still Date', () => {
  assert.deepEqual([...page('https://www.a.test', `[new Date(0).getTime(), new Date('2020-01-02T00:00:00Z').toISOString(), Date.UTC(2020, 0, 1), new Date() instanceof Date, new Date().constructor === Date, Date.length, typeof Date, Object.prototype.toString.call(new Date())]`)], [0, '2020-01-02T00:00:00.000Z', Date.UTC(2020, 0, 1), true, true, 7, 'function', '[object Date]']);
  assert.equal(page('https://www.a.test', 'class Day extends Date { name() { return "day"; } } const d = new Day(); `${d.name()} ${d instanceof Day} ${Math.abs(d - Date.now()) < 1000}`'), 'day true true');
});
check('a frame of another origin keeps the time of now; without a clock nothing is done', () => { assert.ok(Math.abs(page('https://player.b.test', 'Date.now()') - Date.now()) < 5000); assert.equal(clockScript(null, 'https://www.a.test/'), ''); assert.ok(Math.abs(page('https://www.a.test', 'Date.now()', null) - Date.now()) < 5000); });
check('the time zone is set only where it is another one', () => { assert.deepEqual(clockZone(clockNow()), {}); assert.deepEqual(clockZone(null), {}); assert.deepEqual(clockZone({ at: AT, zone: 'Pacific/Chatham' }), { timezoneId: 'Pacific/Chatham' }); });
console.log(failed ? `\ncapture-clock: ${failed} check(s) failed` : '\ncapture-clock: all checks passed'); process.exit(failed ? 1 : 0);
