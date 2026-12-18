// skills/reskin/scripts/deployed/content.mjs — A1 of the deployed leg, `content`: the preview's content against the
// live source and the page's content model, through dom-equality.mjs, slot-coverage.mjs and page-sanity.mjs (each a
// child process, run one after the other, all with --wait-eds so the EDS decoration has settled), then completeness.mjs
// in this process (every link and heading of the saved source page on the preview, nav and footer included).
//   runContent({ dir, slug, preview, env, run, readText })  writes content.json and returns { verdict, domEquality: {
//        exit, report }, slotCoverage: { exit, report }, pageSanity: { exit, report }, completeness: { exit, report },
//        unusedDeltas, gates }. readText(url) reads the preview's text for completeness (default: the browser). A gate that
//        cannot give a verdict throws: a UsageError (exit 2: a setup problem, a stalled decoration), an error with
//        code 3 (bot challenge) or code 124.
//        `run(command, args, { env })` starts a gate and answers { status, signal, stdout, stderr } (a promise or not,
//        as spawnSync's result is shaped); the default is async, so a server in this process can answer a gate.
// Inputs: <dir>/reskin/content-model/<slug>/content-model.json (required: its _provenance.url is the live source and
// _provenance.scope the source scope), <dir>/reskin/normalize/<slug>.mjs (optional: the source-side ledger the capture
// used) and <dir>/reskin/deltas/<slug>.json (optional: the declared differences, handed to dom-equality and
// slot-coverage as --deltas; without one no difference is allowed for and a failed check blocks). page-sanity runs
// only the structure checks (PAGE_SANITY_CHECKS: tables, footnotes, split sentences, text beside an image, accordions, tabs) at 1440 and
// takes no deltas: its failure always blocks. completeness takes no deltas either: a missing item is cleared only by
// adding it or by a waiver with a reason in <dir>/reskin/completeness-waivers.json.
// The verdict is read from the exits alone, except that "advisory" is the gate's own ADVISORY line on stdout
// (deployed/deltas.mjs ADVISORY, printed with exit 0 when a check failed and the delta file says "blocking": false):
//   every gate exits 0 and none printed ADVISORY → PASS · all exit 0, one printed it → ADVISORY · any exit 1 → FAIL
// unusedDeltas is the union of the ids the gates warned of, read from their stdout "WARNING unused delta <id>: …" lines
// (one line per entry, the format both print through deltas.mjs warningLines; the reports hold the same entries but in
// Markdown for people): an allow id, or `metadata.ignore "<key>"` from slot-coverage.
import { existsSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UsageError } from '../figma/errors.mjs';
import { writeJson } from '../figma/io.mjs';
import { childEnv, coded, outputOf, runChild, setupError } from './child.mjs';
import { renderedText, runCompleteness } from './completeness.mjs';
import { ADVISORY, loadDeltas } from './deltas.mjs';
import { deployedDir, readInput } from './io.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
// Both gates sit beside deployed-gate.mjs in both layouts (plugin tree and project copy).
const DOM_EQUALITY = resolve(HERE, '..', 'dom-equality.mjs');
const SLOT_COVERAGE = resolve(HERE, '..', 'slot-coverage.mjs');
const PAGE_SANITY = resolve(HERE, '..', 'page-sanity.mjs');
export const PAGE_SANITY_CHECKS = 'tables,footnotes,split,beside,accordion,tabs';
const UNUSED = /^\s*WARNING unused delta (.+)$/;
const IGNORE_KEY = /^(metadata\.ignore "(?:[^"\\]|\\.)*"): /;
// What a failed gate says on stdout or stderr about the failure itself, for the CLI to quote.
const FINDING = /^\s*(FAIL |text diverges )/;
// page-sanity: its verdict line and the indented findings under it, not its advisories.
const SANITY_FINDING = /^(page-sanity FAIL |  (?!advisory: |\+\d+ more)\S)/;
const MAX_FINDINGS = 15;

// The ids in a gate's stdout WARNING lines. An allow id may hold ": ", so the declared ids are matched first.
function unusedIds(stdout, deltas) {
  const known = (deltas?.text.allow ?? []).map((a) => a.id).sort((a, b) => b.length - a.length);
  const ids = [];
  for (const line of stdout.split('\n')) {
    const rest = line.match(UNUSED)?.[1];
    if (rest === undefined) continue;
    const id = known.find((k) => rest.startsWith(`${k}: `)) ?? rest.match(IGNORE_KEY)?.[1] ?? rest.split(': ')[0];
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

// preview is the record of `deployed-gate preview`.
export async function runContent({ dir, slug, preview, env = process.env, run = runChild, readText = renderedText }) {
  const out = deployedDir(dir, slug);
  const files = { record: join(out, 'content.json'), domEquality: join(out, 'content-dom-equality.md'), slotCoverage: join(out, 'content-slot-coverage.md'), pageSanity: join(out, 'content-page-sanity.md'), completeness: join(out, 'content-completeness.md') };
  for (const f of Object.values(files)) rmSync(f, { force: true });

  if (typeof preview?.url !== 'string' || !preview.url) throw new UsageError(`${join(out, 'preview.json')} has no url: run deployed-gate preview --page ${slug} again`);
  const modelPath = join(dir, 'reskin', 'content-model', slug, 'content-model.json');
  const provenance = readInput(modelPath, 'the content model the reskin captures from the live source')?._provenance;
  if (typeof provenance?.url !== 'string' || !provenance.url.trim()) throw new UsageError(`${modelPath} has no _provenance.url: the live source this page is compared with`);
  const normalizePath = join(dir, 'reskin', 'normalize', `${slug}.mjs`);
  const deltasPath = join(dir, 'reskin', 'deltas', `${slug}.json`);
  const deltas = existsSync(deltasPath) ? loadDeltas(deltasPath) : null;
  const optional = (flag, path, present) => (present ? [flag, path] : []);
  const scope = typeof provenance.scope === 'string' && provenance.scope.trim() ? provenance.scope : null;

  const gates = [
    {
      name: 'dom-equality',
      report: files.domEquality,
      args: [DOM_EQUALITY, '--source', provenance.url, ...(scope ? ['--source-scope', scope] : []), ...optional('--normalize', normalizePath, existsSync(normalizePath)),
        '--rendered', preview.url, '--rendered-scope', 'main', ...optional('--deltas', deltasPath, deltas), '--wait-eds', '--report', files.domEquality],
    },
    {
      name: 'slot-coverage',
      report: files.slotCoverage,
      args: [SLOT_COVERAGE, '--model', modelPath, '--rendered', preview.url, ...optional('--deltas', deltasPath, deltas), '--wait-eds', '--report', files.slotCoverage],
    },
    {
      name: 'page-sanity',
      report: files.pageSanity,
      finding: SANITY_FINDING,
      args: [PAGE_SANITY, '--source', provenance.url, ...(scope ? ['--source-scope', scope] : []), ...optional('--normalize', normalizePath, existsSync(normalizePath)),
        '--rendered', preview.url, '--rendered-scope', 'main', '--widths', '1440', '--checks', PAGE_SANITY_CHECKS, '--wait-eds', '--report', files.pageSanity],
    },
  ];

  const results = [];
  for (const { name, report, args, finding = FINDING } of gates) {
    let r;
    try { r = await run(process.execPath, args, { env: childEnv(env), encoding: 'utf8' }); } catch (e) { throw coded(124, `${name} did not start: ${e.message}`); }
    const stop = setupError(r, { name });
    if (stop) throw stop;
    if ((r.status !== 0 && r.status !== 1) || !existsSync(report)) throw coded(124, `${name} did not give a verdict (exit ${r.status ?? r.signal}): ${outputOf(r)}`);
    const stdout = r.stdout ?? '';
    results.push({
      name,
      exit: r.status,
      report,
      advisory: r.status === 0 && stdout.includes(ADVISORY),
      lines: `${r.stderr ?? ''}\n${stdout}`.split('\n').filter((l) => finding.test(l)).slice(0, MAX_FINDINGS),
      unused: unusedIds(stdout, deltas),
    });
  }

  const done = await runCompleteness({ dir, slug, url: preview.url, report: files.completeness, readText });
  results.push({ name: 'completeness', exit: done.exit, report: done.report, advisory: false, lines: done.lines, unused: [] });

  const [dom, slot, sanity, complete] = results;
  const record = {
    verdict: results.some((g) => g.exit === 1) ? 'FAIL' : results.some((g) => g.advisory) ? 'ADVISORY' : 'PASS',
    domEquality: { exit: dom.exit, report: dom.report },
    slotCoverage: { exit: slot.exit, report: slot.report },
    pageSanity: { exit: sanity.exit, report: sanity.report },
    completeness: { exit: complete.exit, report: complete.report },
    unusedDeltas: [...new Set(results.flatMap((g) => g.unused))],
  };
  writeJson(files.record, record);
  return { ...record, gates: results.map(({ name, exit, report, advisory, lines }) => ({ name, exit, report, advisory, lines })) };
}
