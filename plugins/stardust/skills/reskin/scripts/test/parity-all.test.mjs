#!/usr/bin/env node
/*
 * parity-all: every reskin page through parity-gate, one summary. Run: node <this file>.
 * The CLI check needs playwright (prints a skip line otherwise).
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { overall, summaryMd } from '../parity-all.mjs';

let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

await check('overall: 0 when every page PASSes; 2 on any FAIL or NOT-RUN', () => {
  assert.equal(overall([{ verdict: 'PASS' }]), 0);
  assert.equal(overall([{ verdict: 'PASS' }, { verdict: 'FAIL' }]), 2);
  assert.equal(overall([{ verdict: 'PASS' }, { verdict: 'NOT-RUN' }]), 2);
});
await check('summaryMd: one table row per page with its verdict, blocking count and first finding', () => {
  const md = summaryMd([{ slug: 'a', verdict: 'PASS', blocking: 0, first: '' }, { slug: 'b', verdict: 'FAIL', blocking: 2, first: '1440 columns: Band | x' }]);
  assert.match(md, /\| page \| verdict \| blocking \| first finding \|/);
  assert.match(md, /^\| a \| PASS \| 0 \| {2}\|$/m);
  assert.match(md, /^\| b \| FAIL \| 2 \| 1440 columns: Band \\\| x \|$/m);
});

let playwrightOk = false;
try { await import('playwright'); playwrightOk = true; } catch { console.log('skip  CLI (playwright not importable here)'); }
if (playwrightOk) {
  const ALL = fileURLToPath(new URL('../parity-all.mjs', import.meta.url));
  const FX = fileURLToPath(new URL('./fixtures/parity/', import.meta.url));
  const cwd = mkdtempSync(join(tmpdir(), 'parity-all-'));
  try {
    for (const [slug, render] of [['good', 'render-good.html'], ['stacked', 'render-stacked.html']]) {
      mkdirSync(join(cwd, 'stardust/reskin/content-model', slug), { recursive: true });
      writeFileSync(join(cwd, 'stardust/reskin/content-model', slug, 'content-model.json'), JSON.stringify({ _provenance: { url: join(FX, 'source.html') }, sections: [] }));
      mkdirSync(join(cwd, 'stardust/reskin/pages'), { recursive: true });
      copyFileSync(join(FX, render), join(cwd, 'stardust/reskin/pages', `${slug}.html`));
    }
    mkdirSync(join(cwd, 'stardust/reskin/content-model/_chrome'), { recursive: true });
    await check('CLI: a faithful page and a stacked one exit 2; the summary shows PASS and FAIL; _chrome is no page', async () => {
      const r = await new Promise((done) => {
        const c = spawn(process.execPath, [ALL, '--widths', '1440', '--concurrency', '2'], { cwd });
        let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
        c.on('close', (code) => done({ code, out }));
      });
      assert.equal(r.code, 2, r.out);
      const md = readFileSync(join(cwd, 'stardust/reskin/gates/parity-summary.md'), 'utf8');
      assert.match(md, /^\| good \| PASS \| 0 \|/m, md);
      assert.match(md, /^\| stacked \| FAIL \| [1-9]\d* \| 1440 (?:height|columns): band 2 \"Our focus areas\"/m, md);
      assert.doesNotMatch(md, /_chrome/);
    });
  } finally { rmSync(cwd, { recursive: true, force: true }); }
}

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exitCode = failed ? 1 : 0;
