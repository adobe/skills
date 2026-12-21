#!/usr/bin/env node
/* eslint-disable no-console, no-await-in-loop, no-restricted-syntax, max-len */
// skills/reskin/scripts/parity-gate.mjs — the reskin page against its SOURCE, at 1440 and 360: the same bands in the
// same order, columns, image size and side, large text, dark/light band tone, text over images readable, and the
// header/footer items kept. Style, fonts and colours are the donor's and never judged. Replica's source-spec
// measures both sides (capture once, compare locally); chrome-parity compares the header and footer.
//
//   node parity-gate.mjs <slug> --source <url|file> [--rendered <url|file>] [--widths 1440,360] [--main <sel>] [--capture-only]
//     [--dir stardust] [--stage prototype|migrated] [--recapture] [--headed] [--consent <sel>] [--dismiss <sel,…>] [--no-dismiss] [--locale <tag>]
//
// Writes <dir>/reskin/gates/<slug>/parity-gate.md (the fix list, **Overall: PASS|FAIL|NOT-RUN**) and parity-gate.json.
// Exit 0 PASS, 2 FAIL, 3 source blocked (bot challenge: rerun with --headed), 1 NOT-RUN or error.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { specPath, chromeCachePath, captureArgs, exitToVerdict, resolveReplica } from './parity/source.mjs';
import { assertedBands, figmaHeights, judgeLayout } from './parity/layout.mjs';
import { judgeContrast, probeReadability } from './parity/readability.mjs';
import { judgeChrome } from './parity/chrome.mjs';
import { serveReskinPage } from './deployed/serve.mjs';
import { findRenderedWidgets, readWidgets } from './live-widget.mjs';

export const HELP = `parity-gate — the reskin page against its source (layout, readability, header/footer)
Usage: node parity-gate.mjs <slug> --source <url|file> [--rendered <url|file>] [--widths 1440,360] [--main <sel>] [--capture-only]
  [--dir stardust] [--stage prototype|migrated] [--recapture] [--headed] [--consent <sel>] [--dismiss <sel,…>] [--no-dismiss] [--locale <tag>]
--capture-only: capture the source spec and stop — no render, no report (exit 0 captured).
Exit 0 PASS, 2 FAIL, 3 source blocked, 1 NOT-RUN or error.`;

/** Where the report goes: the migrated sibling's gates sit in migrated/, where reskin-ledger --stage migrated reads them. */
export const reportDir = (dir, slug, stage = 'prototype') => (stage === 'migrated' ? join(dir, 'reskin', 'gates', slug, 'migrated') : join(dir, 'reskin', 'gates', slug));

/** FAIL beats everything, NOT-RUN beats PASS. */
export function overallOf(verdicts) {
  const v = Object.values(verdicts).map((x) => (typeof x === 'string' ? x : x.verdict));
  if (v.includes('FAIL')) return 'FAIL';
  if (!v.length || v.includes('NOT-RUN')) return 'NOT-RUN';
  return 'PASS';
}

const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
export const sectionCell = (f) => {
  const where = typeof f.section === 'number' ? `band ${f.section}` : (f.section ?? '');
  return f.firstText ? `${where} "${f.firstText}"` : where;
};

/** The report: per width the fix list, first cause first, then the n/a lines; the overall verdict last. */
export function reportMd({ slug, source = '', rendered = '', generated = new Date().toISOString(), widths, verdict }) {
  const L = [`# Parity gate — ${slug}`, '', `- Generated: ${generated}`, `- Source: ${source}`, `- Rendered: ${rendered}`, ''];
  for (const [w, r] of Object.entries(widths)) {
    L.push(`## ${w}px — ${r.verdict}`, '');
    if (r.detail) L.push(`NOT-RUN: ${r.detail}`, '');
    const fix = (r.findings || []).filter((f) => f.blocking);
    if (fix.length) {
      L.push('| section | check | source | render | hint |', '|---|---|---|---|---|');
      for (const f of fix) L.push(`| ${cell(sectionCell(f))} | ${cell(f.check)} | ${cell(f.live)} | ${cell(f.build)} | ${cell(f.hint)} |`);
      L.push('');
    } else if (r.verdict === 'PASS') L.push('No layout, readability or header/footer findings.', '');
    for (const f of (r.findings || []).filter((x) => !x.blocking)) L.push(f.verdict === 'advisory' ? `- advisory ${cell(f.check)}: ${cell(f.firstText || f.build)} — ${cell(f.hint)}` : `- NOT-RUN ${cell(f.check)}: ${cell(f.hint)}`);
    for (const n of r.na || []) L.push(`- n/a ${cell(sectionCell(n))} ${cell(n.check)}: ${cell(n.why)}`);
    for (const g of r.folded || []) L.push(`- folded: source band ${g.section} judged whole against rendered sections ${g.build.join(', ')}`);
    if ((r.na || []).length || (r.folded || []).length || (r.findings || []).some((x) => !x.blocking)) L.push('');
  }
  L.push(`**Overall: ${verdict}**`, '');
  return L.join('\n');
}

const CAROUSEL = /carousel|slick|swiper|splide|glide|slider/i;
/** Map<firstText, kinds[]> from the content model: behaviour keys, and carousel-flat from the slot's class when capture recorded no carousel. */
export function behavioursOf(model) {
  const m = new Map();
  for (const s of model?.sections || []) {
    const kinds = Object.keys(s.behaviour || {});
    if (CAROUSEL.test(s.rootClass || '') && !kinds.includes('carousel')) kinds.push('carousel-flat');
    const first = s.headings?.[0]?.text || s.paragraphs?.[0] || s.ordered?.find((o) => o.text)?.text || s.visibleText || '';
    if (kinds.length && first) m.set(first, kinds);
  }
  return m;
}

/** Map<firstText, kinds[]> from the render's [data-behaviour] slots ({ firstText, kinds } per slot). */
export function renderBehavioursOf(list) {
  const m = new Map();
  for (const { firstText, kinds } of list || []) if (String(firstText || '').trim() && kinds?.length) m.set(firstText, kinds);
  return m;
}

export function parseArgs(argv) {
  const o = { slug: null, source: null, rendered: null, widths: [1440, 360], main: null, dir: 'stardust', stage: 'prototype', recapture: false, headed: false, consent: null, dismiss: null, noDismiss: false, locale: null, captureOnly: false };
  const val = (i) => { if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) throw new Error(`${argv[i]} needs a value`); return argv[i + 1]; };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--source') { o.source = val(i); i += 1; } else if (a === '--rendered') { o.rendered = val(i); i += 1; } else if (a === '--widths') { o.widths = val(i).split(',').map(Number); i += 1; if (o.widths.some((w) => !Number.isInteger(w) || w < 200)) throw new Error('--widths takes pixel widths, e.g. 1440,360'); } else if (a === '--main') { o.main = val(i); i += 1; } else if (a === '--dir') { o.dir = val(i); i += 1; } else if (a === '--stage') { o.stage = val(i); i += 1; if (!['prototype', 'migrated'].includes(o.stage)) throw new Error('--stage takes prototype or migrated'); } else if (a === '--consent') { o.consent = val(i); i += 1; } else if (a === '--dismiss') { o.dismiss = val(i); i += 1; } else if (a === '--locale') { o.locale = val(i); i += 1; } else if (a === '--recapture') o.recapture = true;
    else if (a === '--headed') o.headed = true;
    else if (a === '--no-dismiss') o.noDismiss = true;
    else if (a === '--capture-only') o.captureOnly = true;
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
    else if (!o.slug) o.slug = a;
    else throw new Error(`unexpected argument ${a}`);
  }
  if (!o.slug) throw new Error('<slug> is required');
  if (!o.source) throw new Error('--source <url|file> is required');
  return o;
}

const isUrl = (s) => /^https?:\/\//i.test(s);
// async: the source / render are served from this process, so a blocking spawn would starve the server
const run = (args) => new Promise((done) => {
  const c = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; let err = '';
  c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err += d; });
  c.on('error', (e) => done({ status: 1, stdout: out, stderr: `${err}${e.message}` }));
  c.on('close', (status) => done({ status: status ?? 1, stdout: out, stderr: err }));
});
const lastLine = (s) => String(s || '').trim().split('\n').filter(Boolean).pop() || '';

async function serve(target, root) {
  if (isUrl(target)) return { url: target, close: async () => {} };
  if (!existsSync(target)) throw new Error(`no such file: ${target}`);
  return serveReskinPage(target, { root });
}

// wants: dom-equality's live widget evidence for this render (live-widget.mjs); the widgets this page still shows.
async function probeRender(url, width, wants = []) {
  const eds = await import('./deployed/eds.mjs');
  const { loadPlaywright, openBrowser, newContext, goto } = await eds.loadLiveSession();
  await loadPlaywright();
  const browser = await openBrowser({ mode: 'plain' });
  try {
    const page = await (await newContext(browser, { viewport: { width, height: 900 } })).newPage();
    await goto(page, url, { waitUntil: 'load', timeout: 60000 });
    await page.waitForTimeout(500);
    const slots = await page.evaluate(() => [...document.querySelectorAll('main [data-behaviour]')].map((s) => ({ firstText: (s.innerText || '').trim().split('\n')[0].trim(), kinds: s.dataset.behaviour.split(/\s+/).filter(Boolean) })));
    const seen = wants.length ? await page.evaluate(findRenderedWidgets, { scope: 'main', wants: wants.map((x, i) => ({ ...x, i })) }) : [];
    const widgets = wants.filter((x, i) => x.slot && seen[i]?.found && seen[i].slot === x.slot);
    // the slots' own boxes, for the Figma geometry checks that assert a band's height (assertedBands)
    const boxes = await page.evaluate(() => [...document.querySelectorAll('main section[data-slot]')].filter((s) => !s.parentElement.closest('section[data-slot]')).map((s) => { const r = s.getBoundingClientRect(); return { slot: s.dataset.slot, y: Math.round(r.top + window.scrollY), h: Math.round(r.height), firstText: (s.innerText || '').trim().split('\n')[0].trim() }; }));
    return { findings: judgeContrast(await probeReadability(page, { plain: true })), renderBehaviours: renderBehavioursOf(slots), widgets, boxes };
  } finally { await browser.close().catch(() => {}); }
}

// --main names the source's content root only: the render's is always its own <main> (stream-render writes one).
export const compareArgs = (sourceSpec, spec, renderUrl, cmpFile) => [sourceSpec, 'compare', spec, renderUrl, '--json', cmpFile, '--main', 'main'];

async function judgeWidth(w, { o, sourceUrl, renderUrl, work, behaviours, sourceSpec, chromeParity, wants = [], figmaChecks = null }) {
  const spec = JSON.parse(readFileSync(specPath(o.dir, o.slug, w), 'utf8'));
  if (spec.page?.rootFallback) return { verdict: 'NOT-RUN', detail: `content root "${spec._provenance?.main || o.main || 'main'}" not found on the source — measured ${spec.page.root}; pass --main` };
  const cmpFile = join(work, `compare-${w}.json`);
  const cmpArgs = compareArgs(sourceSpec, specPath(o.dir, o.slug, w), renderUrl, cmpFile);
  const c = await run(cmpArgs);
  if (c.status !== 0 && c.status !== 2) return { verdict: 'NOT-RUN', detail: `source-spec compare failed (exit ${c.status}) — ${lastLine(c.stderr)}` };
  const cmp = JSON.parse(readFileSync(cmpFile, 'utf8'));
  if (cmp.buildPage?.rootFallback) return { verdict: 'NOT-RUN', detail: `content root "main" not found on the render — measured ${cmp.buildPage.root}; render the page with stream-render.mjs` };
  // One render visit reads its contrast and its kept behaviours (data-behaviour), which the layout check needs.
  let probe = null; let probeErr = null;
  try { probe = await probeRender(renderUrl, w, wants); } catch (e) { probeErr = e; }
  // a band whose height the page's Figma geometry checks assert at this width's frame: figma.geometry holds it
  const asserted = figmaChecks && probe ? assertedBands(figmaHeights(figmaChecks, w), probe.boxes, cmp) : new Map();
  const layout = judgeLayout(cmp, { width: w, behaviours, renderBehaviours: probe?.renderBehaviours, widgets: probe?.widgets, asserted });
  const findings = [...layout.findings];
  if (probe) findings.push(...probe.findings);
  else { const e = probeErr; findings.push({ section: 'page', firstText: '', check: 'readability', verdict: 'NOT-RUN', live: '—', build: '—', hint: `readability probe failed: ${String(e.message).split('\n')[0]}`, blocking: false }); }
  const chrFile = join(work, `chrome-${w}.json`);
  const chrArgs = [chromeParity, sourceUrl, renderUrl, '--width', String(w), '--live-cache', chromeCachePath(o.slug, w), '--json', chrFile];
  if (o.headed) chrArgs.push('--headed');
  const ch = await run(chrArgs);
  if (existsSync(chrFile) && [0, 2, 4].includes(ch.status)) findings.push(...judgeChrome(JSON.parse(readFileSync(chrFile, 'utf8')), { width: w }));
  else findings.push({ section: 'chrome', firstText: '', check: 'chrome-input', verdict: 'NOT-RUN', live: '—', build: '—', hint: `chrome-parity ended with exit ${ch.status}${ch.status === 3 ? ' (source blocked — rerun with --headed)' : ''} — ${lastLine(ch.stderr)}`, blocking: false });
  let verdict = 'PASS';
  if (findings.some((f) => f.verdict === 'NOT-RUN')) verdict = 'NOT-RUN';
  if (findings.some((f) => f.blocking)) verdict = 'FAIL';
  return { verdict, findings, na: layout.na, folded: layout.folded };
}

/** Why the cached source capture no longer matches the options (null when it does). A file source is served on a fresh port, so its URL is not compared. */
export function staleCapture(o, prov, sourceUrl) {
  if (!prov) return 'no capture';
  if ((o.main || 'main') !== (prov.main || 'main')) return `content root changed (${prov.main || 'main'} → ${o.main || 'main'})`;
  if ((o.locale || 'en-US') !== (prov.locale || 'en-US')) return `locale changed (${prov.locale || 'en-US'} → ${o.locale || 'en-US'})`;
  if (isUrl(o.source) && prov.url !== sourceUrl) return `source changed (${prov.url} → ${sourceUrl})`;
  return null;
}

export async function main(argv, { log = console.log, err = (m) => console.error(`[parity-gate] ${m}`) } = {}) {
  if (argv.includes('--help') || argv.includes('-h')) { log(HELP); return 0; }
  let o;
  try { o = parseArgs(argv); } catch (e) { err(e.message); err(HELP.split('\n')[1]); return 1; }
  const specUrl = resolveReplica('source-spec.mjs'); const chromeUrl = resolveReplica('chrome-parity.mjs');
  if (!specUrl || !chromeUrl) { err('replica scripts not found (source-spec.mjs, chrome-parity.mjs): copy skills/replica/scripts beside the reskin scripts'); return 1; }
  const sourceSpec = fileURLToPath(specUrl); const chromeParity = fileURLToPath(chromeUrl);
  const projectRoot = resolve(o.dir, '..');
  const renderTarget = o.rendered || join(o.dir, 'reskin', 'pages', `${o.slug}.html`);
  const work = reportDir(o.dir, o.slug, o.stage);
  if (!o.captureOnly) mkdirSync(work, { recursive: true });
  const report = o.captureOnly ? () => {} : (widths, verdict, sourceUrl, renderUrl, quiet = false) => {
    const generated = new Date().toISOString();
    writeFileSync(join(work, 'parity-gate.md'), reportMd({ slug: o.slug, source: o.source, rendered: renderTarget, generated, widths, verdict }));
    writeFileSync(join(work, 'parity-gate.json'), `${JSON.stringify({ slug: o.slug, generated, source: o.source, sourceUrl, rendered: renderTarget, renderUrl, overall: verdict, widths }, null, 1)}\n`);
    if (!quiet) log(`parity-gate ${o.slug}: ${verdict} — ${join(work, 'parity-gate.md')}`);
  };
  // Fail closed: a run that crashes or stops early never leaves an earlier PASS behind.
  const notRun = (why, quiet = false) => report(Object.fromEntries(o.widths.map((w) => [w, { verdict: 'NOT-RUN', detail: why, findings: [], na: [] }])), 'NOT-RUN', null, null, quiet);
  notRun('the gate did not finish', true);

  let src; let rnd;
  try {
    src = await serve(o.source, isUrl(o.source) ? null : dirname(resolve(o.source)));
    if (!o.captureOnly) rnd = await serve(renderTarget, projectRoot);
  } catch (e) { await src?.close(); notRun(String(e.message).split('\n')[0]); err(e.message); return 1; }
  try {
    const provOf = (w) => { try { return JSON.parse(readFileSync(specPath(o.dir, o.slug, w), 'utf8'))._provenance || {}; } catch { return null; } };
    if (o.recapture || o.widths.some((w) => staleCapture(o, provOf(w), src.url))) {
      const cap = await run([sourceSpec, ...captureArgs({ url: src.url, slug: o.slug, widths: o.widths, main: o.main, consent: o.consent, dismiss: o.dismiss, noDismiss: o.noDismiss, locale: o.locale, headed: o.headed, dir: o.dir })]);
      const v = exitToVerdict(cap.status);
      if (v) {
        const why = `${v.detail} — ${lastLine(cap.stderr)}`;
        report(Object.fromEntries(o.widths.map((w) => [w, { verdict: 'NOT-RUN', detail: why, findings: [], na: [] }])), 'NOT-RUN', src.url, rnd?.url);
        err(why);
        return cap.status === 3 ? 3 : 1;
      }
    }
    if (o.captureOnly) { log(`parity-gate ${o.slug}: captured — ${o.widths.map((w) => specPath(o.dir, o.slug, w)).join(', ')}`); return 0; }
    let modelFile = join(o.dir, 'reskin', 'content-model', o.slug, 'content-model.json');
    if (!existsSync(modelFile)) modelFile = null;
    const behaviours = modelFile ? behavioursOf(JSON.parse(readFileSync(modelFile, 'utf8'))) : new Map();
    const widths = {};
    // dom-equality's live widget evidence for this render, beside this report (none: nothing is n/a)
    const wants = readWidgets(join(work, 'parity-gate.md'), renderTarget)?.widgets ?? [];
    // the page's Figma geometry checks (figma-gate), when it has them: a band height they assert is figma.geometry's
    const checksFile = join(o.dir, 'reskin', 'figma-checks', `${o.slug}.json`);
    let figmaChecks = null; try { if (existsSync(checksFile)) figmaChecks = JSON.parse(readFileSync(checksFile, 'utf8')); } catch { figmaChecks = null; }
    for (const w of o.widths) widths[w] = await judgeWidth(w, { o, sourceUrl: src.url, renderUrl: rnd.url, work, behaviours, sourceSpec, chromeParity, wants, figmaChecks });
    const verdict = overallOf(widths);
    report(widths, verdict, src.url, rnd.url);
    for (const [w, r] of Object.entries(widths)) {
      log(`  ${w}px ${r.verdict}${r.detail ? ` — ${r.detail}` : ''}`);
      for (const f of (r.findings || []).filter((x) => x.blocking)) log(`    ${sectionCell(f)} ${f.check}: ${f.live} → ${f.build} — ${f.hint}`);
    }
    if (verdict === 'PASS') return 0;
    return verdict === 'FAIL' ? 2 : 1;
  } catch (e) { notRun(`error: ${String(e.message).split('\n')[0]}`); throw e; } finally { await src.close(); await rnd?.close(); }
}

const invoked = (() => { try { return !!process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; } })();
if (invoked) main(process.argv.slice(2)).then((code) => { process.exitCode = code; }).catch((e) => { console.error(`[parity-gate] error: ${String(e.message).split('\n')[0]}`); process.exitCode = 1; });
