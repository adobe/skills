#!/usr/bin/env node
// skills/reskin/scripts/test/parity-gate.test.mjs — the parity gate: overall verdict, the report, the content-model
// behaviours, and end to end (skipped without playwright) a stacked render FAILs on columns, a faithful one PASSes,
// a render with no <main> is NOT-RUN, and a source behind a bot wall exits 3 without writing a spec.
// Run: node <this file>.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { overallOf, reportMd, behavioursOf, renderBehavioursOf, parseArgs, reportDir, compareArgs, staleCapture } from '../parity-gate.mjs';

let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

await check('reportMd: an advisory finding is listed as advisory with its text and leaves a PASS width PASS', () => {
  const md = reportMd({ slug: 'p', generated: 'g', verdict: 'PASS', widths: { 1440: { verdict: 'PASS', findings: [{ section: 'footer', firstText: 'LinkedIn', check: 'chrome-extra', verdict: 'advisory', live: '—', build: 'LinkedIn', hint: 'h', blocking: false }], na: [] } } });
  assert.match(md, /^- advisory chrome-extra: LinkedIn — h$/m);
  assert.doesNotMatch(md, /NOT-RUN chrome-extra/);
  assert.match(md, /No layout, readability or header\/footer findings\./);
});

await check('compareArgs: --main names the source root; the render is always measured at its own main', () => {
  const args = compareArgs('ss.mjs', 'spec.json', 'http://x/p', 'cmp.json');
  assert.deepEqual(args, ['ss.mjs', 'compare', 'spec.json', 'http://x/p', '--json', 'cmp.json', '--main', 'main']);
});

await check('staleCapture: recapture when the content root, locale or source URL changed; a file source ignores its served URL', () => {
  const prov = { url: 'https://example.com/a', main: 'main', locale: 'en-US' };
  assert.equal(staleCapture({ source: 'https://example.com/a' }, prov, 'https://example.com/a'), null);
  assert.match(staleCapture({ source: 'https://example.com/a' }, null, 'https://example.com/a'), /no capture/);
  assert.match(staleCapture({ source: 'https://example.com/a', main: '#main' }, prov, 'https://example.com/a'), /content root/);
  assert.match(staleCapture({ source: 'https://example.com/a', locale: 'de-DE' }, prov, 'https://example.com/a'), /locale/);
  assert.match(staleCapture({ source: 'https://example.com/b' }, prov, 'https://example.com/b'), /source/);
  assert.equal(staleCapture({ source: 'page.html' }, { ...prov, url: 'http://127.0.0.1:1/page.html' }, 'http://127.0.0.1:2/page.html'), null);
});

await check('overallOf: NOT-RUN beats PASS, FAIL beats NOT-RUN, nothing judged is NOT-RUN', () => {
  assert.equal(overallOf({ 1440: 'PASS', 360: 'NOT-RUN' }), 'NOT-RUN');
  assert.equal(overallOf({ 1440: { verdict: 'FAIL' }, 360: { verdict: 'NOT-RUN' } }), 'FAIL');
  assert.equal(overallOf({ 1440: 'PASS', 360: 'PASS' }), 'PASS');
  assert.equal(overallOf({}), 'NOT-RUN');
});

await check('reportMd: fix-list table, hint, n/a lines and the overall line', () => {
  const md = reportMd({ slug: 'home', widths: { 1440: { verdict: 'FAIL', findings: [{ section: 2, firstText: 'Our focus | areas', check: 'columns', live: '3 across', build: '1 across', hint: 'lay the cards out 3 across', blocking: true }], na: [{ section: 4, firstText: 'Slides', check: 'height', why: 'carousel flattened' }] } }, verdict: 'FAIL' });
  assert.match(md, /\*\*Overall: FAIL\*\*/);
  assert.match(md, /- Generated: /);
  assert.match(md, /\| section \| check \| source \| render \| hint \|/);
  assert.match(md, /\| band 2 "Our focus \\\| areas" \| columns \| 3 across \| 1 across \| lay the cards out 3 across \|/);
  assert.match(md, /n\/a band 4 "Slides" height: carousel flattened/);
});

await check('behavioursOf: behaviour keys by first text, carousel from the slot class', () => {
  const m = behavioursOf({ sections: [
    { rootClass: 'faq', headings: [{ text: 'FAQ' }], behaviour: { accordion: {} } },
    { rootClass: 'hero swiper', paragraphs: ['Slide one'] },
    { rootClass: 'plain', headings: [{ text: 'Plain' }] },
  ] });
  assert.deepEqual([...m], [['FAQ', ['accordion']], ['Slide one', ['carousel-flat']]]);
  const kept = behavioursOf({ sections: [{ rootClass: 'swiper', paragraphs: ['Slide one'], behaviour: { carousel: { slides: [[0, 1], [1, 2]] } } }] });
  assert.deepEqual([...kept], [['Slide one', ['carousel']]]);
});
await check('renderBehavioursOf: the render\'s data-behaviour slots by first text; empty text or kinds are skipped', () => {
  const m = renderBehavioursOf([{ firstText: 'Our pipeline', kinds: ['carousel', 'dialog'] }, { firstText: '', kinds: ['tabs'] }, { firstText: 'X', kinds: [] }]);
  assert.deepEqual([...m], [['Our pipeline', ['carousel', 'dialog']]]);
});

await check('parseArgs: --capture-only sets captureOnly', () => {
  assert.equal(parseArgs(['p', '--source', 's', '--capture-only']).captureOnly, true);
  assert.equal(parseArgs(['p', '--source', 's']).captureOnly, false);
});
await check('parseArgs: slug and --source required; --widths parsed', () => {
  assert.throws(() => parseArgs(['home']), /--source/);
  assert.deepEqual(parseArgs(['home', '--source', 'x.html', '--widths', '1440']).widths, [1440]);
  assert.throws(() => parseArgs(['home', '--source', 'x', '--bogus']), /unknown option/);
});

await check('--stage migrated writes beside the sibling gates the ledger reads', () => {
  assert.equal(parseArgs(['home', '--source', 'x']).stage, 'prototype');
  assert.equal(parseArgs(['home', '--source', 'x', '--stage', 'migrated']).stage, 'migrated');
  assert.throws(() => parseArgs(['home', '--source', 'x', '--stage', 'live']), /--stage/);
  assert.equal(reportDir('stardust', 'home', 'prototype'), join('stardust', 'reskin', 'gates', 'home'));
  assert.equal(reportDir('stardust', 'home', 'migrated'), join('stardust', 'reskin', 'gates', 'home', 'migrated'));
});

let playwrightOk = false;
try { await import('playwright'); playwrightOk = true; } catch { console.log('skip  end to end (playwright not importable here)'); }

if (playwrightOk) {
  const GATE = fileURLToPath(new URL('../parity-gate.mjs', import.meta.url));
  const FX = fileURLToPath(new URL('./fixtures/parity/', import.meta.url));
  const cwd = mkdtempSync(join(tmpdir(), 'parity-gate-'));
  const gate = (args) => new Promise((done) => {
    const c = spawn(process.execPath, [GATE, ...args], { cwd });
    let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
    c.on('close', (code) => done({ code, out }));
  });
  const md = () => readFileSync(join(cwd, 'stardust/reskin/gates/home/parity-gate.md'), 'utf8');
  try {
    await check('e2e: --capture-only writes the source spec and no report (exit 0)', async () => {
      const r = await gate(['cap', '--source', join(FX, 'source.html'), '--widths', '1440', '--capture-only']);
      assert.equal(r.code, 0, r.out);
      assert.ok(existsSync(join(cwd, 'stardust/reskin/spec/cap-1440.json')));
      assert.ok(!existsSync(join(cwd, 'stardust/reskin/gates/cap/parity-gate.md')), 'no report');
    });
    await check('e2e: a render that stacks the 3-across band FAILs on columns (exit 2)', async () => {
      const r = await gate(['home', '--source', join(FX, 'source.html'), '--rendered', join(FX, 'render-stacked.html'), '--widths', '1440']);
      assert.equal(r.code, 2, r.out);
      assert.match(md(), /\| columns \| 3 across \| 1 across \|/);
      assert.match(md(), /\*\*Overall: FAIL\*\*/);
      assert.ok(existsSync(join(cwd, 'stardust/reskin/gates/home/parity-gate.json')));
    });
    await check('e2e: a faithful render in the donor style PASSes (exit 0)', async () => {
      const r = await gate(['home', '--source', join(FX, 'source.html'), '--rendered', join(FX, 'render-good.html'), '--widths', '1440']);
      assert.equal(r.code, 0, `${r.out}\n${md()}`);
      assert.match(md(), /\*\*Overall: PASS\*\*/);
    });
    await check('e2e: a rerun that cannot start leaves NOT-RUN, never the earlier PASS (exit 1)', async () => {
      assert.match(md(), /\*\*Overall: PASS\*\*/, 'precondition: the previous run passed');
      const r = await gate(['home', '--source', join(FX, 'source.html'), '--rendered', join(FX, 'no-such-render.html'), '--widths', '1440']);
      assert.equal(r.code, 1, r.out);
      assert.match(md(), /\*\*Overall: NOT-RUN\*\*/);
    });
    await check('e2e: a render with no <main> is NOT-RUN on the content root (exit 1)', async () => {
      const r = await gate(['home', '--source', join(FX, 'source.html'), '--rendered', join(FX, 'render-nomain.html'), '--widths', '1440']);
      assert.equal(r.code, 1, r.out);
      assert.match(md(), /NOT-RUN: content root "main" not found on the render/);
      assert.match(md(), /\*\*Overall: NOT-RUN\*\*/);
    });
    await check('e2e: a source behind a bot wall exits 3 and writes no spec', async () => {
      const wall = createServer((req, res) => { res.writeHead(403, { server: 'cloudflare', 'cf-ray': '1', 'content-type': 'text/html' }); res.end('<html><title>Just a moment...</title><body>Just a moment...</body></html>'); });
      await new Promise((ok) => wall.listen(0, '127.0.0.1', ok));
      try {
        const r = await gate(['blocked', '--source', `http://127.0.0.1:${wall.address().port}/`, '--rendered', join(FX, 'render-good.html'), '--widths', '1440']);
        assert.equal(r.code, 3, r.out);
        assert.ok(!existsSync(join(cwd, 'stardust/reskin/spec/blocked-1440.json')), 'no spec written');
        assert.match(readFileSync(join(cwd, 'stardust/reskin/gates/blocked/parity-gate.md'), 'utf8'), /source blocked \(exit 3\)/);
      } finally { wall.closeAllConnections(); await new Promise((ok) => wall.close(ok)); }
    });
  } finally { rmSync(cwd, { recursive: true, force: true }); }
}

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exitCode = failed ? 1 : 0;
