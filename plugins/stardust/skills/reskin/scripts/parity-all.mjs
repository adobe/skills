#!/usr/bin/env node
/* eslint-disable no-console, no-await-in-loop, no-restricted-syntax, max-len */
// skills/reskin/scripts/parity-all.mjs — every reskin page through parity-gate, one summary.
//
//   node parity-all.mjs [--dir stardust] [--concurrency 3] [--widths 1440,360] [--main <sel>] [--capture-only]
//
// A page is a <dir>/reskin/content-model/<slug>/ (not _chrome); its source is the model's _provenance.url (or source).
// Writes <dir>/reskin/gates/parity-summary.md (| page | verdict | blocking | first finding |), except with --capture-only.
// Exit 0 every page PASS (or captured), 2 any FAIL or NOT-RUN, 1 usage.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reportDir, sectionCell } from './parity-gate.mjs';

export const HELP = `parity-all — every reskin page through parity-gate, one summary
Usage: node parity-all.mjs [--dir stardust] [--concurrency 3] [--widths 1440,360] [--main <sel>] [--capture-only]
Exit 0 every page PASS, 2 any FAIL or NOT-RUN, 1 usage.`;

const GATE = fileURLToPath(new URL('./parity-gate.mjs', import.meta.url));
const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();

export const overall = (rows) => (rows.every((r) => r.verdict === 'PASS' || r.verdict === 'CAPTURED') ? 0 : 2);

export function summaryMd(rows) {
  const n = (v) => rows.filter((r) => r.verdict === v).length;
  return [
    '# Parity summary', '',
    `${rows.length} pages: ${n('PASS')} PASS, ${n('FAIL')} FAIL, ${n('NOT-RUN')} NOT-RUN. Each page's fix list is in gates/<page>/parity-gate.md.`, '',
    '| page | verdict | blocking | first finding |', '|---|---|---|---|',
    ...rows.map((r) => `| ${cell(r.slug)} | ${r.verdict} | ${r.blocking} | ${cell(r.first)} |`), '',
  ].join('\n');
}

export function parseArgs(argv) {
  const o = { dir: 'stardust', concurrency: 3, widths: null, main: null, captureOnly: false };
  const val = (i) => { if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) throw new Error(`${argv[i]} needs a value`); return argv[i + 1]; };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dir') { o.dir = val(i); i += 1; } else if (a === '--concurrency') { o.concurrency = Number(val(i)); i += 1; if (!Number.isInteger(o.concurrency) || o.concurrency < 1) throw new Error('--concurrency takes a whole number ≥ 1'); } else if (a === '--widths') { o.widths = val(i); i += 1; } else if (a === '--main') { o.main = val(i); i += 1; } else if (a === '--capture-only') o.captureOnly = true;
    else throw new Error(`unknown argument ${a}`);
  }
  return o;
}

/** Each page with its source; a model without one has source null (NOT-RUN). */
export function pagesOf(dir) {
  const root = join(dir, 'reskin', 'content-model');
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== '_chrome').map((d) => {
    let source = null;
    try { const m = JSON.parse(readFileSync(join(root, d.name, 'content-model.json'), 'utf8')); source = m._provenance?.url || m.source || null; } catch { /* no model: NOT-RUN */ }
    return { slug: d.name, source };
  }).sort((a, b) => a.slug.localeCompare(b.slug));
}

const gate = (args) => new Promise((done) => {
  const c = spawn(process.execPath, [GATE, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
  c.on('error', (e) => done({ code: 1, out: `${out}${e.message}` }));
  c.on('close', (code) => done({ code: code ?? 1, out }));
});
const lastLine = (s) => String(s || '').trim().split('\n').filter(Boolean).pop() || '';

/** The page's row from the report this run wrote; an older or missing report is NOT-RUN. */
function rowOf(dir, slug, since, res) {
  let j = null;
  try { j = JSON.parse(readFileSync(join(reportDir(dir, slug), 'parity-gate.json'), 'utf8')); } catch { /* none */ }
  if (!j || !(Date.parse(j.generated) >= since)) return { slug, verdict: 'NOT-RUN', blocking: 0, first: `no report — ${lastLine(res.out)}` };
  const fx = Object.entries(j.widths || {}).flatMap(([w, r]) => (r.findings || []).filter((f) => f.blocking).map((f) => ({ w, f })));
  const notRun = Object.entries(j.widths || {}).find(([, r]) => r.verdict === 'NOT-RUN');
  const first = fx.length ? `${fx[0].w} ${fx[0].f.check}: ${sectionCell(fx[0].f)} — ${fx[0].f.hint}` : (notRun ? `${notRun[0]} ${notRun[1].detail || 'NOT-RUN'}` : '');
  return { slug, verdict: j.overall, blocking: fx.length, first };
}

export async function main(argv, { log = console.log, err = (m) => console.error(`[parity-all] ${m}`) } = {}) {
  if (argv.includes('--help') || argv.includes('-h')) { log(HELP); return 0; }
  let o;
  try { o = parseArgs(argv); } catch (e) { err(e.message); err(HELP.split('\n')[1]); return 1; }
  const pages = pagesOf(o.dir);
  if (!pages.length) { err(`no pages under ${join(o.dir, 'reskin', 'content-model')}`); return 1; }
  const rows = new Array(pages.length);
  let next = 0;
  const worker = async () => {
    while (next < pages.length) {
      const i = next; next += 1;
      const { slug, source } = pages[i];
      if (!source) { rows[i] = { slug, verdict: 'NOT-RUN', blocking: 0, first: 'the content model has no _provenance.url' }; continue; }
      const args = [slug, '--source', source, '--dir', o.dir];
      if (o.widths) args.push('--widths', o.widths);
      if (o.main) args.push('--main', o.main);
      if (o.captureOnly) args.push('--capture-only');
      const since = Date.now();
      const res = await gate(args);
      if (o.captureOnly) rows[i] = { slug, verdict: res.code === 0 ? 'CAPTURED' : 'NOT-RUN', blocking: 0, first: res.code === 0 ? '' : lastLine(res.out) };
      else rows[i] = rowOf(o.dir, slug, since - 1000, res);
      log(`  ${slug}: ${rows[i].verdict}${rows[i].first ? ` — ${rows[i].first}` : ''}`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(o.concurrency, pages.length) }, worker));
  const code = overall(rows);
  if (o.captureOnly) { log(`parity-all: ${rows.filter((r) => r.verdict === 'CAPTURED').length}/${rows.length} captured`); return code; }
  const out = join(o.dir, 'reskin', 'gates', 'parity-summary.md');
  mkdirSync(join(o.dir, 'reskin', 'gates'), { recursive: true });
  writeFileSync(out, summaryMd(rows));
  log(`parity-all: ${rows.filter((r) => r.verdict === 'PASS').length}/${rows.length} PASS — ${out}`);
  return code;
}

const invoked = (() => { try { return !!process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; } })();
if (invoked) main(process.argv.slice(2)).then((code) => { process.exitCode = code; }).catch((e) => { console.error(`[parity-all] error: ${String(e.message).split('\n')[0]}`); process.exitCode = 1; });
