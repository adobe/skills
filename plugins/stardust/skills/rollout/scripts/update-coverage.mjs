#!/usr/bin/env node
/**
 * rollout/update-coverage.mjs — deterministic state-writer for the delivery loop.
 *
 * The per-page delivery itself is the LLM-driven `deploy` methodology; this helper
 * just records the outcome so the loop stays honest and resumable. Call it after
 * each page's deploy step, and after each block converts.
 *
 * Page:   node update-coverage.mjs <slug>  --status <s> [--url <deployedUrl>] [--error <msg>]
 * Block:  node update-coverage.mjs --block <id> --status <s> [--eds-name <name>]
 * Gate:   node update-coverage.mjs --gate stardust/replica/gates/all-<w>/summary.json [--pin]
 *   A stale EDS row needs a fresh measurement at the same width and host.
 *   Record each verdict in delivery.gate. A failure changes verified or deployed to failed.
 *   Each failed host and width must pass before verification (#125).
 *   A capture error alone keeps the last measurement. Without one, gate.pass is null.
 *   If an old capture error alone failed the page, restore its deployed status.
 *   --pin (replica's first page first: a page delivered by its own track before rollout ran): each
 *   matched row that passes is also pinned — `delivery.pinned` {by: 'first-page', table, at} — and a
 *   pending / content-pending / stale one moves to `deployed` (deployedUrl from the table's eds
 *   origin + the row's path), so `verify.mjs --slug <slug>` (the slug is printed) records it verified
 *   through the gate, never by hand. Rows match by slug OR path, so the inventory's slug need not be
 *   the track's. inventory.mjs never re-flags a pinned row `stale` when its migrated HTML changes;
 *   a gate verdict still applies to it, and a page write `--status pending|stale` unpins it.
 * New:    node update-coverage.mjs --new <slug> --path </delivered/path> --template <id> --origin <origin> [--title <t>] [--status <s>]
 *   page  <status>: pending | converting | deployed | verified | stale | failed
 *   block <status>: pending | converted | deployed | verified | failed
 *   A module mapped to EDS default content (no block needed) is recorded
 *   `--block <id> --status converted --eds-name default-content`; it is never counted pending.
 *
 *   --new adds a page that was built OUTSIDE the migrated tree — a search results page from the
 *   dynamics phase (D2), a landing page for a redirect — so it enters coverage, `verify.mjs --all`,
 *   `optimize.mjs` and the assembled sitemap (a recorded hands-off run left its D2-built search
 *   page out of all three because only captured pages had rows). The row: `templateId` = --template,
 *   `blocks` [], `delivery` pending (or --status). The pages schema allows no origin property, so
 *   the origin is recorded in `source.migratedHtml` as `<origin>:<slug>` (there is no migrated file
 *   to hash; `sourceHash` is a stable digest of origin + slug + path). The template row in
 *   templates.json is created or extended. Idempotent: the same slug again updates the row (a slug
 *   that belongs to a captured page is refused; a path already owned by another slug is refused).
 *   `inventory.mjs` keeps these rows on a re-run (the origin marker identifies them; status untouched)
 *   until the migrated tree holds a file for the slug or a migrated page owns the path — the line runs once.
 *
 * Re-derives templates.json + rollout.json roll-ups after every write.
 *
 * Safe under a fan-out: the whole read-modify-write (pages or blocks, then the roll-ups) runs
 * under one cross-process lock, `<out>/.coverage.lock`, and every file is written through a
 * tmp + rename, so several cluster subagents recording rows at once never lose one and a reader
 * never sees a half-written file. A lock older than 60 s (a crashed writer) is reclaimed; waiting
 * longer than 30 s for one is an error (exit 1) naming the owner.
 *
 * Writes (under --out, default stardust/rollout): coverage/pages.json (page + new forms) or
 * coverage/blocks.json (block form), then coverage/templates.json and rollout.json when
 * they exist. One result line on stdout. Exit 0 ok, 2 usage, 1 missing ledger / refused row.
 */
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { readJSON, writeJSON, rollupTemplates, rollupConfig, acquireLock, gateRowVerdict,
  gateFailureIsCaptureErrorOnly, gateHolds, recordGate, gatePassChecker, stalePass, staleTargets,
} from './lib.mjs';
import { readFileSync } from 'node:fs';

// --help prints this file's usage header, so an agent never reads the source to learn the flags.
if (process.argv.includes('--help') || process.argv.includes('-h')) {
  const src = readFileSync(new URL(import.meta.url), 'utf8');
  const header = src.match(/\/\*\*[\s\S]*?\*\//);
  console.log(header ? header[0].replace(/^\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim() : 'no usage header');
  process.exit(0);
}

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const OUT = arg('out', 'stardust/rollout');
const status = arg('status', null);
const blockId = arg('block', null);
const newSlug = arg('new', null);
const slug = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : null;

const pagesPath = join(OUT, 'coverage', 'pages.json');
const blocksPath = join(OUT, 'coverage', 'blocks.json');
const templatesPath = join(OUT, 'coverage', 'templates.json');
const configPath = join(OUT, 'rollout.json');
const now = new Date().toISOString();
const PAGE_STATUSES = ['pending', 'converting', 'deployed', 'verified', 'content-pending', 'stale', 'failed'];

// One lock for the four files: taken BEFORE the first read, released at exit (every path below
// ends in process.exit or falls off the end). The reads that follow therefore see the latest write.
try { acquireLock(join(OUT, '.coverage')); } catch (e) { console.error(`rollout: ${e.message}`); process.exit(1); }

function reRoll() {
  const pagesDoc = readJSON(pagesPath);
  const blocksDoc = readJSON(blocksPath);
  const tDoc = readJSON(templatesPath);
  const config = readJSON(configPath);
  const pages = (pagesDoc && pagesDoc.pages) || [];
  if (tDoc) { rollupTemplates(tDoc, pages); tDoc.generatedAt = now; writeJSON(templatesPath, tDoc); }
  if (config) { rollupConfig(config, pages, blocksDoc && blocksDoc.blocks, now); writeJSON(configPath, config); }
}

// --- New row (a page built outside the migrated tree) ---------------------------
// The origin marker lives in source.migratedHtml (`<origin>:<slug>`) — a real migrated file is a
// path with a slash, so the two never collide.
const isOriginMarker = (s) => typeof s === 'string' && /^[a-z][a-z0-9-]*:[^/]+$/.test(s);

if (newSlug) {
  const path = arg('path', null);
  const template = arg('template', null);
  const origin = arg('origin', null);
  const title = arg('title', null);
  const newStatus = status || 'pending';
  const errs = [];
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(newSlug)) errs.push('--new <slug>: letters, digits, . _ - only');
  if (!path || !path.startsWith('/')) errs.push('--path </delivered/path> required (root-relative, extensionless)');
  if (!template) errs.push('--template <id> required');
  if (!origin || !/^[a-z][a-z0-9-]*$/.test(origin)) errs.push('--origin <token> required (lowercase, e.g. dynamics)');
  if (!PAGE_STATUSES.includes(newStatus)) errs.push(`--status must be one of ${PAGE_STATUSES.join('|')}`);
  if (errs.length) {
    console.error('usage: update-coverage.mjs --new <slug> --path </delivered/path> --template <id> --origin <origin> [--title <t>] [--status <s>]');
    for (const e of errs) console.error(`  ${e}`);
    process.exit(2);
  }
  const doc = readJSON(pagesPath);
  if (!doc) { console.error(`rollout: ${pagesPath} not found — run inventory.mjs first.`); process.exit(1); }
  doc.pages = Array.isArray(doc.pages) ? doc.pages : [];
  const normPath = path.length > 1 ? path.replace(/\/+$/, '') : path;
  const clash = doc.pages.find((p) => p.slug !== newSlug && (p.path || '') === normPath);
  if (clash) { console.error(`rollout: path ${normPath} already belongs to "${clash.slug}" — not added.`); process.exit(1); }
  let row = doc.pages.find((p) => p.slug === newSlug);
  if (row && !(row.source && isOriginMarker(row.source.migratedHtml))) {
    console.error(`rollout: "${newSlug}" is a captured page (source ${row.source && row.source.migratedHtml}) — record its status with \`${newSlug} --status <s>\` instead.`);
    process.exit(1);
  }
  const source = {
    migratedHtml: `${origin}:${newSlug}`,
    metaJson: null,
    sourceHash: `sha256:${createHash('sha256').update(`${origin}:${newSlug}:${normPath}`).digest('hex')}`,
  };
  let verb;
  if (row) {
    row.path = normPath;
    if (title) row.title = title;
    row.templateId = template;
    row.source = source;
    row.blocks = Array.isArray(row.blocks) ? row.blocks : [];
    row.delivery = row.delivery || { status: newStatus, deployedUrl: null, deployedAt: null, verifiedAt: null, error: null };
    if (status) row.delivery.status = newStatus;
    verb = 'updated';
  } else {
    row = { slug: newSlug, path: normPath, title: title || newSlug, templateId: template, source, blocks: [], delivery: { status: newStatus, deployedUrl: null, deployedAt: null, verifiedAt: null, error: null } };
    doc.pages.push(row);
    doc.pages.sort((a, b) => String(a.slug).localeCompare(String(b.slug)));
    verb = 'added';
  }
  doc.generatedAt = now;
  writeJSON(pagesPath, doc);

  // The row joins its template group (created when new) so the template roll-up counts it.
  const tDoc = readJSON(templatesPath);
  if (tDoc && Array.isArray(tDoc.templates)) {
    for (const t of tDoc.templates) {
      if (t.id !== template && Array.isArray(t.pages) && t.pages.includes(newSlug)) { t.pages = t.pages.filter((s) => s !== newSlug); t.pageCount = t.pages.length; }
    }
    let t = tDoc.templates.find((x) => x.id === template);
    if (!t) { t = { id: template, representativeSlug: newSlug, pages: [], pageCount: 0, blocks: [] }; tDoc.templates.push(t); tDoc.templates.sort((a, b) => String(a.id).localeCompare(String(b.id))); }
    t.pages = Array.isArray(t.pages) ? t.pages : [];
    if (!t.pages.includes(newSlug)) t.pages.push(newSlug);
    t.pages.sort();
    t.pageCount = t.pages.length;
    tDoc.generatedAt = now;
    writeJSON(templatesPath, tDoc);
  }
  reRoll();
  console.log(`${newSlug} ${verb} (${origin}) → ${normPath}   template ${template} · ${row.delivery.status}`);
  process.exit(0);
}

if (blockId) {
  const STATUSES = ['pending', 'converted', 'deployed', 'verified', 'failed'];
  if (!status || !STATUSES.includes(status)) { console.error(`block status must be one of ${STATUSES.join('|')}`); process.exit(2); }
  const doc = readJSON(blocksPath);
  if (!doc) { console.error(`rollout: ${blocksPath} not found — run blocks.mjs first.`); process.exit(1); }
  const b = (doc.blocks || []).find((x) => x.id === blockId);
  if (!b) { console.error(`rollout: no block "${blockId}".`); process.exit(1); }
  b.delivery = b.delivery || {};
  b.delivery.status = status;
  const edsNameArg = arg('eds-name', null);
  if (edsNameArg) b.delivery.edsBlockName = edsNameArg;
  if (status === 'converted') b.delivery.convertedAt = now;
  doc.generatedAt = now;
  writeJSON(blocksPath, doc);
  reRoll();
  console.log(`block ${blockId} → ${status}`);
  process.exit(0);
}

// Store only the fields coverage reports, not the full gate table or its probes.
function coverageRow(row, origin) {
  return {
    pass: row.pass, edsOrigin: row.edsOrigin || origin,
    passWithOverride: row.passWithOverride ?? !!row.override,
    failing: row.failing, clipPass: row.clipPass, contentPass: row.contentPass,
    unitPass: row.unitPass, heightPass: row.heightPass,
    ...(row.measurementId ? { measurementId: row.measurementId, slug: row.slug } : {}),
    pct: row.pct, heightDelta: row.heightDelta, clipped: row.clipped ?? null,
    content: row.content || null, reasons: row.reasons || [],
    override: row.override?.verdict || null,
    ...(row.staleEds ? { staleEds: true } : {}),
  };
}

function mergeGate(prev, raw, source) {
  const { origin, width, at, file } = source;
  const pass = gateRowVerdict(raw);
  const row = coverageRow(raw, origin);
  if (source.pin && row.measurementId) row.firstPage = true;
  const targets = new Map(Object.entries(prev?.targets || {}));
  const hit = { at, file, row, width };
  if (raw.probeErrors?.length) row.probeErrors = raw.probeErrors;
  if (recordGate(targets, width, hit) === false) return prev;
  const { stale, failure } = gateHolds(targets);
  const held = failure || stale;
  if (held) {
    const gate = { ...held.row, width: held.width, table: held.file, at: now,
      pass: failure ? false : null };
    if (stale) {
      gate.staleEds = staleTargets(targets);
      gate.error = 'STALE EDS: run --recapture-eds at ' + Object.keys(gate.staleEds).join(', ');
    } else if (pass === null && raw.error) {
      gate.error = raw.error;
      gate.table = file;
    }
    return { ...gate, targets: Object.fromEntries(targets) };
  }
  const captureOnly = gateFailureIsCaptureErrorOnly('gate: ' + (prev?.reasons || []).join('; '));
  if (pass === null && typeof prev?.pass === 'boolean' && !captureOnly) {
    return { ...prev, error: raw.error, table: file, at: now };
  }
  return { ...row, pass, table: file, at: now, targets: Object.fromEntries(targets),
    ...(pass === null ? { error: raw.error } : {}) };
}

function applyGate(delivery, gate) {
  delivery.gate = gate;
  const previous = delivery.status;
  const failedGate = previous === 'failed' && delivery.error?.startsWith('gate: ');
  if (gate.pass === false) {
    if (failedGate || ['deployed', 'verified'].includes(previous)) {
      delivery.status = 'failed';
      delivery.error = 'gate: ' + (gate.reasons?.join('; ') || 'FAIL');
    }
  } else if (gate.staleEds && previous === 'verified') {
    delivery.status = 'deployed';
    delivery.verifiedAt = null;
  } else if (failedGate && (gate.pass || gateFailureIsCaptureErrorOnly(delivery.error))) {
    delivery.status = 'deployed';
    delivery.error = null;
  }
}

// Gate ingest (#125): the pixel table's rows into delivery.gate
const gateFile = arg('gate', null);
if (gateFile) {
  const table = readJSON(gateFile);
  if (!table || !Array.isArray(table.rows)) { console.error(`rollout: ${gateFile} is not a gate-all summary (no rows[])`); process.exit(1); }
  const doc = readJSON(pagesPath);
  if (!doc) { console.error(`rollout: ${pagesPath} not found — run inventory.mjs first.`); process.exit(1); }
  const PIN = process.argv.includes('--pin');
  const eds = table._provenance?.eds || null;
  const width = String(table._provenance?.breakpoint ?? 'unknown');
  const at = Date.parse(table._provenance?.writtenAt || now);
  if (!Number.isFinite(at)) throw new Error(gateFile + ': invalid writtenAt');
  const source = { origin: eds, width, at, file: gateFile, pin: PIN };
  const check = gatePassChecker(doc.pages);
  let matched = 0; let flipped = 0; const pinned = [];
  for (const r of table.rows) {
    const p = (doc.pages || []).find((x) => x.slug === r.slug || (r.path && x.path === r.path));
    if (!p) continue;
    matched += 1;
    p.delivery = p.delivery || {};
    const edsOrigin = r.edsOrigin || eds;
    const proof = r.pass ? r.measurementId : r.passWithOverride;
    const invalid = edsOrigin && proof && r.pct != null
      && await check({ ...r, edsOrigin }, width, gateFile, PIN && p);
    const measured = Number.isFinite(r.pct) && !r.probeErrors?.length;
    const missing = PIN && !measured && gateRowVerdict(r) !== false;
    const row = invalid || missing ? { ...r, staleEds: true, pct: null } : r;
    const gate = mergeGate(p.delivery.gate, row, source);
    if (gate === p.delivery.gate) continue;
    const before = p.delivery.status;
    applyGate(p.delivery, gate);
    await stalePass(p, check);
    if (before !== p.delivery.status) flipped += 1;
    if (PIN && measured && gateRowVerdict(row) && gate.pass) {
      p.delivery.pinned = { by: 'first-page', table: gateFile, at: now };
      if (['pending', 'content-pending', 'stale'].includes(p.delivery.status)) {
        // The first page already shipped. Only a new PUT advances deployedAt.
        p.delivery.status = 'deployed';
        p.delivery.error = null;
        flipped += 1;
        if (eds && (r.path || p.path)) p.delivery.deployedUrl = `${eds.replace(/\/$/, '')}${r.path || p.path}`;
      }
      pinned.push(p.slug);
    }
  }
  doc.generatedAt = now;
  writeJSON(pagesPath, doc);
  reRoll();
  console.log(`gate ${gateFile} → ${matched} of ${table.rows.length} rows matched, ${flipped} status flip(s)${PIN ? `, pinned ${pinned.length}: ${pinned.join(', ') || '-'}` : ''}`);
  process.exit(0);
}

// Page update
if (!slug || !status || !PAGE_STATUSES.includes(status)) {
  console.error(`usage: update-coverage.mjs <slug> --status <${PAGE_STATUSES.join('|')}> [--url <u>] [--error <m>]`);
  console.error('   or: update-coverage.mjs --block <id> --status <pending|converted|deployed|verified|failed> [--eds-name <n>]');
  console.error('   or: update-coverage.mjs --gate stardust/replica/gates/all-<w>/summary.json [--pin]');
  console.error('   or: update-coverage.mjs --new <slug> --path </path> --template <id> --origin <origin> [--title <t>] [--status <s>]');
  process.exit(2);
}
const doc = readJSON(pagesPath);
if (!doc) { console.error(`rollout: ${pagesPath} not found — run inventory.mjs first.`); process.exit(1); }
const page = (doc.pages || []).find((p) => p.slug === slug);
if (!page) { console.error(`rollout: no page with slug "${slug}".`); process.exit(1); }

const gate = page.delivery?.gate;
const mismatch = status === 'verified' && await stalePass(page, gatePassChecker(doc.pages));
if (status === 'verified' && (gate?.staleEds || gate?.pass === false || mismatch)) {
  if (mismatch) {
    writeJSON(pagesPath, doc);
    reRoll();
  }
  const issue = mismatch || gate?.error || page.delivery.error || 'gate failed';
  console.error('rollout: ' + slug + ': ' + issue);
  process.exit(1);
}
const url = arg('url', null);
page.delivery = page.delivery || {};
page.delivery.status = status;
if (status === 'deployed') { page.delivery.deployedAt = now; if (url) page.delivery.deployedUrl = url; }
if (status === 'verified') { page.delivery.verifiedAt = now; if (url) page.delivery.deployedUrl = url; }
page.delivery.error = status === 'failed' ? (arg('error', 'unspecified')) : null;
if (['pending', 'stale'].includes(status)) delete page.delivery.pinned; // re-delivery asked for: unpin
doc.generatedAt = now;
writeJSON(pagesPath, doc);
reRoll();

const config = readJSON(configPath);
const c = config && config.lastRun && config.lastRun.pages;
console.log(`${slug} → ${status}${c ? `   (${c.verified} verified / ${c.deployed} deployed / ${c.pending + c.stale} remaining of ${c.total})` : ''}`);
