#!/usr/bin/env node
// skills/replica/scripts/test/check-once.test.mjs — the quick check without a browser: arguments, the visible-text
// comparison (split markup, short strings, repeated and self-varying strings), one width's verdict, the page row
// update-coverage reads, which failures get the detailed probes, the deadline hint, --help in an empty directory.
// Run: node <this file>.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gateRowVerdict } from '../../../rollout/scripts/lib.mjs';
import { formatSummary, freezeHintSeconds, haystack, hintSeconds, missingText, notLive, pageRow, parseArgs, pickDetails, seedReference, shadowText, shows, widthResult, WIDTHS } from '../check-once.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'check-once.mjs');
let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${String(e.message).split('\n').join('\n  ')}`); } };
const item = (text, y = 0, kind = 'text', state = 'visible') => ({ kind, state, text, y, h: 20 });
const ok = { pass: true, alignedPct: 0.4, pct: 3, heightDelta: 2, reasons: [] };
const read = { overflow: 0, missing: [] };

check('parseArgs: four widths and 1 % by default; bad values are refused', () => {
  const o = parseArgs(['--only', 'a, b'], {}); assert.deepEqual(o.widths, WIDTHS); assert.equal(o.threshold, 1); assert.deepEqual(o.only, ['a', 'b']);
  assert.equal(parseArgs(['freeze'], {}).cmd, 'freeze');
  for (const bad of [['--widths', 'x'], ['--nope'], ['--only'], ['accept', 'a', '--width', '360'], ['--stage', 'live']]) assert.throws(() => parseArgs(bad, {}));
});
check('shows: markup may split a string, a short one must match a whole word', () => {
  const h = haystack('Our tours\nBuy now for $ 5 only\nFrenchman');
  assert.ok(shows(h, 'our TOURS')); assert.ok(shows(h, 'Buy now for only')); assert.ok(shows(haystack('Reserve yourtable today'), 'reserve your table'));
  assert.ok(!shows(h, 'French')); assert.ok(!shows(h, 'Contact our team in Rome'));
});
check('missingText: names what is gone once; hidden, self-varying and accepted strings do not count', () => {
  const items = [item('English'), item('English', 900), item('Hello'), item('Off screen', 0, 'text', 'hidden'), item('12 seats left', 500), item('Today: Monday', 50), item('photo', 0, 'image')];
  assert.deepEqual(missingText(items, 'hello', { variable: [{ y: 490, h: 40 }], allow: ['today: monday'] }).map((m) => m.text), ['English']);
});
check('widthResult: pixels, overflow and text each fail it; an unread page or a missing row is an error, never a pass', () => {
  assert.equal(widthResult(ok, read).pass, true); assert.equal(widthResult(ok, read).pct, 0.4);
  assert.equal(widthResult(ok, { overflow: 4, missing: [] }).pass, true); assert.equal(widthResult(ok, { overflow: 5, missing: [] }).pass, false);
  assert.match(widthResult(ok, { overflow: 0, missing: [item('English')] }).reasons[0], /missing text 1: "English"/);
  assert.equal(widthResult({ ...ok, pass: false, reasons: ['aligned 2 %'] }, read).pass, false);
  for (const r of [widthResult(ok, { error: 'timeout' }), widthResult(ok, null), widthResult(null, read), widthResult({ error: 'missing capture', pct: null }, read)]) { assert.equal(r.pass, false); assert.ok(r.error); }
  const a = widthResult({ ...ok, pass: false, passWithOverride: true, override: { reason: 'live ad' } }, read); assert.equal(a.pass, true); assert.equal(a.accepted, 'live ad');
  assert.equal(widthResult({ ...ok, pass: false, passWithOverride: true, override: { reason: 'x' } }, { overflow: 40, missing: [] }).pass, false);
});
check('pageRow: the worst width decides, in the shape the rollout ledger reads', () => {
  const page = (widths) => pageRow({ slug: 'a', path: '/a', build: 'https://x.test/a', widths });
  const good = widthResult(ok, read); const bad = widthResult(ok, { overflow: 30, missing: [] }); const err = widthResult({ error: 'missing capture', pct: null }, read);
  assert.equal(gateRowVerdict(page({ 360: good, 1440: good })), true);
  const r = page({ 360: bad, 1440: good }); assert.equal(gateRowVerdict(r), false); assert.deepEqual(r.reasons, ['360: overflow +30px']);
  assert.equal(gateRowVerdict(page({ 360: err, 1440: good })), null); assert.equal(gateRowVerdict(page({ 360: err, 1440: bad })), false);
  assert.deepEqual(page({ 360: bad, 768: bad }).reasons, ['360, 768: overflow +30px']);
  assert.equal(page({}).pass, false);
});
check('pickDetails: worst first, every template before a second page of one', () => {
  const row = (slug, template, pct) => ({ slug, template, widths: { 360: { pass: false, pixelPass: false, pct, missing: [], overflow: 0 }, 768: { pass: true }, 1024: { pass: false, pixelPass: true, pct: 0, overflow: 90 } } });
  assert.deepEqual(pickDetails([row('a', 't', 9), row('b', 't', 8), row('c', 'u', 2)], 2).map((d) => d.slug), ['a', 'c']);
  assert.deepEqual(pickDetails([{ slug: 'e', widths: { 360: { pass: false, error: 'x', missing: [] } } }], 5), []);
});
check('hintSeconds stays between 15 minutes and 4 hours; the summary lists failures first', () => {
  assert.equal(hintSeconds(1, 4, 3), 900); assert.equal(hintSeconds(5000, 4, 3), 14400); assert.ok(hintSeconds(50, 4, 1) > hintSeconds(50, 4, 3));
  assert.equal(freezeHintSeconds(1, 4, 1), 1500, 'one page on one browser gets four full instrument deadlines'); assert.equal(freezeHintSeconds(5000, 4, 3), 28800);
  const rows = [{ slug: 'good', pass: true, pct: 0, reasons: [], widths: { 360: widthResult(ok, read) } }, { slug: 'poor', pass: false, pct: 3, reasons: ['360: x'], widths: {} }];
  const md = formatSummary({ _provenance: { widths: [360], stage: 'published', threshold: 1, writtenAt: 'now' }, totals: { pages: 2, pass: 1 }, rows });
  assert.ok(md.indexOf('poor') < md.indexOf('good'));
});
check('a frozen reference is reused by the prototype stage; the crawl screenshot never decides', () => {
  const g = mkdtempSync(join(tmpdir(), 'check-once-seed-')); const from = join(g, 'all-768', 'p'); mkdirSync(from, { recursive: true });
  assert.equal(seedReference('p', 768, g), false, 'nothing frozen');
  for (const f of ['baseline.json', 'baseline.png', 'live-snapshot.json']) writeFileSync(join(from, f), f);
  assert.equal(seedReference('p', 768, g), true); assert.deepEqual(readdirSync(join(g, 'p-768')).sort(), ['baseline.json', 'baseline.png', 'live-snapshot.json']);
  assert.equal(seedReference('p', 768, g), false, 'an existing archetype reference is kept'); rmSync(g, { recursive: true, force: true });
  assert.match(notLive({ instrument: 'crawl-fullpage', note: 'freeze exit 124' }, 768), /not captured.*freeze exit 124/);
  assert.equal(notLive({ instrument: 'stitch-live' }, 768), null); assert.equal(notLive({ instrument: 'crawl-fullpage' }, 1440, true), null, 'a blocked site keeps its one screenshot');
});
check('shadowText reads open and nested shadow roots, never hidden parts, styles or an unrendered host', () => {
  const el = (tagName, innerText = '', { hidden = false, attrs = {}, shadow = null } = {}) => ({ nodeType: 1, tagName, innerText, checkVisibility: () => !hidden, getAttribute: (a) => attrs[a] ?? null, attrs, shadowRoot: shadow });
  const root = (...els) => ({ childNodes: els, querySelectorAll: (s) => (s === '*' ? els : els.filter((e) => ['alt', 'aria-label', 'title'].some((a) => e.attrs?.[a]))) });
  const inner = el('X-INNER', '', { shadow: root(el('P', 'Nested')) });
  const host = el('X-CARD', '', { shadow: root(el('STYLE', 'p{}'), el('P', 'Opening hours'), el('P', 'Hidden', { hidden: true }), el('IMG', '', { attrs: { alt: 'Map' } }), inner) });
  const off = el('X-OFF', '', { hidden: true, shadow: root(el('P', 'Closed')) });
  const had = globalThis.document; globalThis.document = root(host, off, el('P', 'Light'));
  try { assert.deepEqual(shadowText().split('\n'), ['Opening hours', 'Map', 'Nested']); } finally { globalThis.document = had; }
});
check('--help answers in an empty directory and writes nothing', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'check-once-help-'));
  const r = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8', cwd });
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /Usage/); assert.deepEqual(readdirSync(cwd), []); rmSync(cwd, { recursive: true, force: true });
});
console.log(failed ? `\ncheck-once: ${failed} check(s) failed` : '\ncheck-once: all checks passed');
process.exit(failed ? 1 : 0);
