#!/usr/bin/env node
// skills/reskin/scripts/test/parity-chrome.test.mjs — the parity gate's header/footer verdict over a chrome-parity
// --json record: lost or invented items and lost sticky/fixed positioning block; style and size are the donor's.
// Run: node <this file>.
import assert from 'node:assert/strict';
import { judgeChrome } from '../parity/chrome.mjs';

let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };
const rec = (name, findings, extra = {}) => ({ regions: [{ name, findings, ...extra }] });

await check('position blocks only when a fixed/sticky source header is not kept; any other change is advisory', () => {
  const pos = (msg) => judgeChrome(rec('header', [{ kind: 'REGION STYLE', msg }]), { width: 1440 })[0];
  assert.equal(pos('position sticky → static').blocking, true);
  assert.equal(pos('position fixed → relative').blocking, true);
  assert.equal(pos('position relative → static').blocking, false);
  assert.equal(pos('position relative → static').verdict, 'advisory');
  assert.equal(pos('position static → sticky').blocking, false);
  assert.equal(pos('position sticky → fixed').blocking, false);
});
await check('EXTRA build text with no source is an advisory chrome-extra, not blocking (calibration: icon labels, collapsed mobile lists)', () => {
  const f = judgeChrome(rec('header', [{ kind: 'EXTRA', text: 'Search Search Close', msg: 'build <button> "Search Search Close" has no live source' }]), { width: 1440 });
  assert.equal(f.length, 1);
  assert.equal(f[0].check, 'chrome-extra');
  assert.equal(f[0].blocking, false);
  assert.equal(f[0].verdict, 'advisory');
  assert.equal(f[0].section, 'header');
  assert.equal(f[0].firstText, 'Search Search Close');
});

await check('MISSING source text blocks as chrome-missing', () => {
  const f = judgeChrome(rec('footer', [{ kind: 'MISSING', text: 'Privacy', msg: 'live <a> "Privacy" has no build element' }]), { width: 360 });
  assert.equal(f.length, 1);
  assert.equal(f[0].check, 'chrome-missing');
  assert.equal(f[0].blocking, true);
});

await check('style, size and advisory deltas are the donor\'s — no findings', () => {
  const f = judgeChrome(rec('header', [
    { kind: 'PAIR', text: 'Home', msg: 'fontFamily Arial → Inter' },
    { kind: 'REGION BOX', msg: 'height 80 → 64' },
    { kind: 'REGION STYLE', msg: 'backgroundColor rgb(0, 0, 0) → rgb(255, 255, 255)' },
    { kind: 'ICONS', msg: '3 live vs 2 build' },
    { kind: 'ICON', msg: 'icon #1: width 20 → 24' },
    { kind: 'GLYPH WIDTH', advisory: true, msg: '2 pair(s)' },
    { kind: 'NAMES', advisory: true, msg: '1 carried' },
    { kind: 'REST STATE', advisory: true, msg: 'left out' },
    { kind: 'REGION OFFSET', advisory: true, msg: 'page Δy' },
  ]), { width: 1440 });
  assert.deepEqual(f, []);
});

await check('REGION STYLE position sticky → static blocks', () => {
  const f = judgeChrome(rec('header', [{ kind: 'REGION STYLE', msg: 'position sticky → static (fixed/sticky chrome must stay fixed/sticky — seam symmetry)' }]), { width: 1440 });
  assert.equal(f.length, 1);
  assert.equal(f[0].check, 'chrome-position');
  assert.equal(f[0].live, 'sticky');
  assert.equal(f[0].build, 'static');
  assert.equal(f[0].blocking, true);
});

await check('an accepted finding does not block', () => {
  assert.deepEqual(judgeChrome(rec('header', [{ kind: 'EXTRA', text: 'Menu', msg: 'x', accepted: 'donor burger', advisory: true }]), { width: 360 }), []);
});

await check('an input-error region is NOT-RUN, its other findings ignored', () => {
  const f = judgeChrome(rec('footer', [
    { kind: 'MISSING', msg: 'REGION footer: on the live page, not on the build' },
    { kind: 'REGION', input: true, advisory: true, msg: 'x — input error' },
  ], { inputError: 'build: no element matches "footer"' }), { width: 1440 });
  assert.equal(f.length, 1);
  assert.equal(f[0].verdict, 'NOT-RUN');
  assert.equal(f[0].check, 'chrome-input');
  assert.equal(f[0].blocking, false);
  assert.match(f[0].hint, /no element matches "footer"/);
});

await check('no record → nothing to judge', () => {
  assert.deepEqual(judgeChrome(null, { width: 1440 }), []);
});

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exitCode = failed ? 1 : 0;
