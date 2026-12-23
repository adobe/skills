#!/usr/bin/env node
/* eslint-disable no-console, no-restricted-syntax, max-len, object-curly-newline, no-await-in-loop */
/**
 * rollout/record-delivery.mjs — the bookkeeping of a delivery built directly from documents, in one command: what is
 * delivered, how it was judged, what is left. Nothing is measured or published here.
 *
 * Usage: node stardust/scripts/rollout/record-delivery.mjs --source <url> --live <https://branch--repo--org.aem.live>
 *          [--archetypes <slug,…>] [--content content]
 * In order: content-tree → inventory → blocks (each block with code under blocks/ is converted) → every page that
 * answers 200 on --live is deployed → the verdicts of check-once (gates/check/summary.json) → verify → optimize →
 * assemble. Run it as often as you like: it reads the documents and the check again each time.
 * Prints what is left, one line per gap, failed pages first: a failed page stays failed until it passes the check. Exit 0 nothing left, 2 something is, 1 error.
 * Writes: stardust/migrated/, stardust/rollout/ (through the scripts it runs).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = 'stardust/rollout'; const CHECK = 'stardust/replica/gates/check/summary.json';
const MAX_PCT = 1; // check-once's bar
const readJson = (f, d = null) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };

/** What still stands between this delivery and done. Pure. */
export function gaps({ pages = [], checked = null, p1 = null, noDocument = [] }) {
  const by = (s) => pages.filter((p) => p.delivery.status === s).map((p) => p.path); const out = [];
  const line = (n, l) => { if (l.length) out.push(`${n}: ${l.length} — ${l.slice(0, 12).join(', ')}${l.length > 12 ? ', …' : ''}`); };
  line('failed', by('failed'));
  line('no document', noDocument);
  line('not live', [...by('pending'), ...by('stale'), ...by('converting')]);
  const seen = new Set(((checked && checked.rows) || []).map((r) => r.slug));
  line('not checked', pages.filter((p) => !seen.has(p.slug)).map((p) => p.path));
  line('not checked at every width', ((checked && checked.rows) || []).filter((r) => (r.unchecked || []).length).map((r) => `${r.path || r.slug} (${r.unchecked.join(', ')})`));
  const bar = checked && checked._provenance && checked._provenance.threshold;
  if (bar > MAX_PCT) out.push(`checked at ${bar} % instead of ${MAX_PCT} %: run check-once.mjs again without --threshold`);
  line('live, not verified', by('deployed'));
  if (p1 === null) out.push('no scorecard: optimize did not run'); else if (p1 > 0) out.push(`open P1 findings: ${p1} — ${OUT}/optimize/findings.json`);
  return out;
}
/** org, site and ref from https://<ref>--<site>--<org>.aem.live */
export const siteOf = (live) => { const m = /^https?:\/\/(.+?)--(.+)--([^.-][^.]*?)\.aem\.(?:live|page)/.exec(live); return m ? { ref: m[1], site: m[2], org: m[3] } : null; };

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').match(/\n\/\*\*[\s\S]*?\*\//)[0].replace(/^\n\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim()); return 0; }
  const arg = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : null; };
  const source = arg('source'); const live = (arg('live') || '').replace(/\/$/, '');
  if (!source || !live) { console.error('usage: record-delivery.mjs --source <url> --live <https://branch--repo--org.aem.live>'); return 1; }
  const run = (s, args, ok = [0]) => {
    const r = spawnSync(process.execPath, [join(HERE, s), ...args], { encoding: 'utf8', maxBuffer: 64e6 });
    if (!ok.includes(r.status)) throw new Error(`${s} exit ${r.status}: ${(r.stderr || r.stdout).trim().split('\n').slice(-3).join(' | ')}`);
    return r.stdout;
  };
  const tree = run('content-tree.mjs', [...(arg('content') ? ['--content', arg('content')] : []), ...(arg('archetypes') ? ['--archetypes', arg('archetypes')] : [])], [0, 2]);
  run('inventory.mjs', ['--site-url', source]);
  const cfgFile = join(OUT, 'rollout.json'); const cfg = readJson(cfgFile); const da = siteOf(live);
  cfg.site = { ...cfg.site, liveHost: live, ...(da ? { da } : {}) }; writeFileSync(cfgFile, `${JSON.stringify(cfg, null, 2)}\n`);
  run('blocks.mjs', []);
  for (const b of (readJson(join(OUT, 'coverage/blocks.json'), {}).blocks || [])) if (existsSync(join('blocks', b.id)) && b.status !== 'converted') run('update-coverage.mjs', ['--block', b.id, '--status', 'converted', '--eds-name', b.id]);
  const coverage = () => readJson(join(OUT, 'coverage/pages.json'), { pages: [] }).pages;
  // a failed page is tried again: the check and verify below fail it again if nothing changed
  const queue = coverage().filter((p) => ['pending', 'stale', 'converting', 'failed'].includes(p.delivery.status));
  const up = [];
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (queue.length) { const p = queue.shift(); const r = await fetch(live + p.path, { method: 'HEAD', signal: AbortSignal.timeout(20000) }).catch(() => null); if (r && r.ok) up.push(p); }
  }));
  for (const p of up) run('update-coverage.mjs', [p.slug, '--status', 'deployed', '--url', live + p.path]);
  if (existsSync(CHECK)) run('update-coverage.mjs', ['--gate', CHECK]);
  const v = run('verify.mjs', ['--base', live], [0, 1, 3]);
  const o = run('optimize.mjs', ['--base', live, '--all'], [0, 1]);
  run('assemble.mjs', []);
  const p1 = ((readJson(join(OUT, 'optimize/scorecard.json')) || {}).current || {}).severity?.P1 ?? null;
  const left = gaps({ pages: coverage(), checked: readJson(CHECK), p1, noDocument: ((/^no document yet: (.*)$/m.exec(tree) || [])[1] || '').split(', ').filter(Boolean) });
  const n = coverage().filter((p) => p.delivery.status === 'verified').length;
  console.log(`record-delivery: ${n} of ${coverage().length} page(s) verified on ${live}`);
  for (const l of left) console.log(`left — ${l}`);
  if (left.some((l) => l.startsWith('failed'))) console.log(v.split('\n').filter((l) => /fail|✗/i.test(l)).slice(0, 10).join('\n'));
  if (p1) console.log(o.split('\n').filter((l) => /P1/.test(l)).slice(0, 10).join('\n'));
  return left.length ? 2 : 0;
}
const real = (p) => { try { return realpathSync(p); } catch { return p; } };
if (process.argv[1] && fileURLToPath(import.meta.url) === real(process.argv[1])) main().then((c) => { process.exitCode = c; }, (e) => { console.error(`record-delivery: ${e.message}`); process.exitCode = 1; });
