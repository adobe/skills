#!/usr/bin/env node
/**
 * deploy-batch.mjs — resumable, concurrent PUT → preview → live driver for DA.
 *
 * Solves the "no bundled batch driver" gap (stardust multitest finding #4):
 * the deploy/rollout docs say "long batches run in the background, re-drive
 * FAILs" but shipped no runnable driver, so every operator hand-rolled a serial
 * bash loop that (a) doesn't parallelise, (b) loses its log on restart, and
 * (c) re-PUTs pages that are already live. A transient API blip mid-run then
 * left a half-deployed tree with no record of what succeeded.
 *
 * This driver:
 *   - reads/writes a PERSISTENT ledger (default content/.deploy-ledger.json) so
 *     a re-run skips pages already LIVE (verified on the delivery tree), and
 *     only re-drives the failures;
 *   - runs PUT → preview → live with a bounded concurrency pool;
 *   - retries 000 / 408 / 429 / 5xx with capped exponential backoff — and, on
 *     the admin calls (PUT source, POST preview, POST live), a 401 the same way;
 *   - APPENDS to its log (never truncates), so the record survives a restart;
 *   - verifies the delivered .plain.html (200 + 0 about:error) before flipping a
 *     page to `live` — admin 200 != delivered (guardrail #6/#13).
 *
 * 401 policy — the same as da-media-upload.mjs (an expired token once left an
 * 894-row batch failing file by file for hours; a valid token can be answered
 * 401 under a concurrent burst, so one 401 must not halt):
 *   preflight — if the token is a JWT whose `exp` has passed, exit 3 before any
 *       request, naming the expiry (a non-JWT token, or one without exp, is
 *       simply tried).
 *   any 401 from the admin API — retried with the same bounded backoff as a 429.
 *   a 401 that persists through its retries on ANY page HALTS the batch: no new
 *       page starts, pages already in flight finish, the ledger is persisted
 *       (lock-safe), one stderr line
 *         HALT <path> 401 after <n> attempts — refresh <the token's variable or file> and re-run: <the same command>
 *       and exit 3. The halted page keeps its previous ledger status (`attempts`
 *       incremented), the pages not attempted keep theirs — no page is ever
 *       marked put-fail / preview-fail / live-fail because of a 401 (it prints
 *       HALT, not FAIL). The same command resumes from the ledger.
 *
 * Reskin publish rule — when <--stardust>/state.json has flow "reskin" and the
 * batch publishes, a page whose coverage row (rollout/coverage/pages.json, matched
 * by web path) the rule refuses (reskinPublishable, skills/stardust/scripts/lib/
 * publish.mjs: its own sibling gate not gated, held, or its type's archetype not
 * gated) is previewed only, never published: ledger `previewed` with `held: "<slug>:
 * <reason>"`, a `HELD <path> — <slug>: <reason>` line, and exit 1. Pages that are
 * not state pages (nav, footer, a coverage --new row) publish as before. Fails
 * closed: an unreadable state.json, or a reskin run whose coverage pages.json or
 * ledger can't be read, exits 2 before any request. Under a Figma donor each page
 * the rule admits is measured on its own fresh preview (reskin deployed/sanity.mjs)
 * before live, and the result is recorded as the page's own preview evidence in
 * the reskin ledger (reskin-ledger.mjs applyPreview): a FAIL is a repair round and
 * holds the page; an unmeasurable preview holds it without a round. --no-publish
 * skips the hold but still measures and records Figma pages (rollout marks them
 * deployed after preview), printing `PREVIEW SANITY <path> — …` for a failure.
 *
 * Exit codes: 0 every page live (previewed with --no-publish); 1 some pages
 *   failed for a reason other than a 401, or were held by the reskin publish rule
 *   (re-run the same command to re-drive them — succeeded pages are skipped);
 *   2 usage error or fatal; 3 token halt
 *   (expired JWT before any request, or a 401 that persisted through its
 *   retries — refresh the token and re-run the same command).
 *
 * Token: --token-file <path>, --token-env <NAME>, else DA_TOKEN, else the file named
 * by ADOBE_IMS_TOKEN_FILE (read once at start, trimmed) — the shared rule, daTokenSource
 * in skills/stardust/scripts/lib/da-token.mjs. Never printed, never part of the
 * re-run command, never written to the ledger or the log; the read errors, expiry and
 * HALT lines name the source (variable or file), never the value.
 *
 * Idempotent: PUT/preview/live are all safe to repeat. Safe to Ctrl-C and re-run.
 *
 * Usage:
 *   DA_TOKEN=… node deploy-batch.mjs --org <org> --repo <repo> --branch <branch> \
 *     --content content [--stardust stardust] [--paths list.txt] [--concurrency 4] [--no-publish] \
 *     [--force] [--ledger path] [--log path] [--retries 4] [--backoff-ms 500] \
 *     [--token-env DA_TOKEN | --token-file <path>]
 *
 * --content   dir of *.html body-fragment files (default: content). Each file's
 *             path relative to this dir, minus .html, is its DA/web path.
 * --stardust  the project's stardust dir (default: stardust), read for the reskin
 *             publish rule only.
 * --paths     optional newline-delimited file of web paths (no extension) to
 *             restrict the run to a subset (re-drive only these).
 * --no-publish  preview only; do not POST /live/ (query-index won't build — see #2).
 * --force     ignore the ledger; re-drive every page.
 *
 * Publish guard (publish-guard.mjs): while <content>/.deploy-allow exists (replica's
 * extend pass writes it, `extend-roster.mjs publish`), only the documents it lists (web
 * paths, one per line) are sent, with or without --force. A --paths entry it does not
 * list exits 2 before any request, its file on disk or not. So does a missing guard
 * while the project's ledger shows an open extend pass, and a --content that is not
 * a directory directly under the project then. No guard file and no open pass:
 * nothing changes.
 * --concurrency  parallel pages in flight (default 4; DA admin tolerates ~4-6).
 * --retries   attempts after the first for 000/408/429/5xx and 401 (default 4).
 * --backoff-ms  base delay of the capped exponential backoff (default 500).
 * --token-env  environment variable holding the token (default DA_TOKEN).
 * --token-file read the token from this file instead (one of the two flags, never
 *             both; a missing or empty file is a usage error, exit 2).
 *
 * Test hooks (environment, read once at start; the production defaults are
 * unchanged when unset):
 *   DA_SOURCE_BASE        DA source API base    (default https://admin.da.live/source)
 *   AEM_ADMIN_BASE        admin API base        (default https://admin.hlx.page)
 *   DEPLOY_VERIFY_ORIGIN  origin for the delivered .plain.html check
 *                         (default https://<branch>--<repo>--<org>.aem.live, .aem.page with --no-publish)
 *
 * No external deps — uses Node's global fetch/FormData/Blob (Node 18+).
 */
import { readFile, appendFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { mergeLedger } from './file-lock.mjs';
import { publishGuard } from './publish-guard.mjs';

// The shared rules (contracts.mjs) live beside browser.mjs in the master skill's scripts dir: the plugin tree or the Setup step 7 copy.
const CONTRACTS = ['../../stardust/scripts/contracts.mjs', '../stardust/contracts.mjs']
  .map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u));
if (!CONTRACTS) {
  console.error('deploy-batch: contracts.mjs not found (looked in ../../stardust/scripts/ and ../stardust/). Copy the master skill\'s scripts dir to stardust/scripts/stardust/ (skills/stardust/SKILL.md § Setup).');
  process.exit(1);
}
const { documentPath, daTokenSource, readDaToken, jwtExpiry, pathKey, reskinPublishable, isFigmaReskin, loadSibling } = await import(CONTRACTS.href);

// --help prints this file's usage header, so an agent never reads the source to learn the flags.
if (process.argv.includes('--help') || process.argv.includes('-h')) {
  const src = readFileSync(new URL(import.meta.url), 'utf8');
  const header = src.match(/\/\*\*[\s\S]*?\*\//);
  console.log(header ? header[0].replace(/^\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim() : 'no usage header');
  process.exit(0);
}

const DA_SRC = process.env.DA_SOURCE_BASE || 'https://admin.da.live/source';
const ADMIN = process.env.AEM_ADMIN_BASE || 'https://admin.hlx.page';
const VERIFY_ORIGIN = process.env.DEPLOY_VERIFY_ORIGIN || '';
const TOKEN_EXIT = 3;

function parseArgs(argv) {
  const a = { content: 'content', stardust: 'stardust', concurrency: 4, publish: true, force: false, retries: 4, backoffMs: 500 };
  for (let i = 2; i < argv.length; i += 1) {
    const k = argv[i];
    const next = () => argv[(i += 1)];
    if (k === '--org') a.org = next();
    else if (k === '--repo') a.repo = next();
    else if (k === '--branch') a.branch = next();
    else if (k === '--content') a.content = next();
    else if (k === '--stardust') a.stardust = next();
    else if (k === '--paths') a.paths = next();
    else if (k === '--ledger') a.ledger = next();
    else if (k === '--log') a.log = next();
    else if (k === '--concurrency') a.concurrency = Math.max(1, +next() || 4);
    else if (k === '--retries') a.retries = Math.max(0, +next() || 4);
    else if (k === '--backoff-ms') a.backoffMs = Math.max(0, +next() || 500);
    else if (k === '--no-publish') a.publish = false;
    else if (k === '--force') a.force = true;
    else if (k === '--token-env') a.tokenEnv = next();
    else if (k === '--token-file') a.tokenFile = next();
    else throw new Error(`unknown arg: ${k}`);
  }
  if (!a.org || !a.repo || !a.branch) throw new Error('--org, --repo and --branch are required');
  // The token source (daTokenSource, lib/da-token.mjs — the uploader's rule): one file or one variable, never
  // both. The file is read here, once, before anything else runs; the value lives on `token` only and every
  // message names the source (tokenLabel, and readDaToken's errors), never the value.
  const src = daTokenSource(a, process.env);
  Object.assign(a, { tokenFile: src.tokenFile, tokenEnv: src.tokenEnv, tokenVia: src.via });
  a.token = readDaToken(src, process.env);
  if (!a.token) throw new Error(`missing token in env ${a.tokenEnv}`);
  a.ledger ||= path.join(a.content, '.deploy-ledger.json');
  a.log ||= path.join(a.content, '.deploy-log.jsonl');
  return a;
}

// How the messages name the token and say how to refresh it — the variable or the file, never the value.
const tokenLabel = (a) => (a.tokenFile ? `the token in ${a.tokenFile}${a.tokenVia === 'ADOBE_IMS_TOKEN_FILE' ? ' (ADOBE_IMS_TOKEN_FILE)' : ''}` : a.tokenEnv);
const refreshHint = (a) => (a.tokenFile ? `write a fresh token to ${a.tokenFile}` : `refresh ${a.tokenEnv}`);
// The exact command to re-run once the token is fresh: same script, same arguments (the token itself is
// never on the command line — it comes from the environment variable, or from the --token-file path).
// Same helpers as da-media-upload.
const shellQuote = (s) => (/^[A-Za-z0-9_./:=@%+,-]+$/.test(s) ? s : `'${s.replace(/'/g, "'\\''")}'`);
const rerunCommand = (a) => (a.tokenFile
  ? `node ${process.argv.slice(1).map(shellQuote).join(' ')}   (after writing the fresh token to ${a.tokenFile})`
  : `${a.tokenEnv}=<fresh token> node ${process.argv.slice(1).map(shellQuote).join(' ')}`);

// The reskin publish rule (reskinPublishable): web path key → "slug: reason" for each coverage row the rule
// refuses. Not a reskin run (no state.json, another flow) → empty. Fails closed: an unreadable state.json,
// coverage pages.json or ledger throws, and main exits 2 before any request.
async function reskinHolds(dir) {
  const holds = new Map();
  const read = (f, what) => {
    try { return JSON.parse(readFileSync(f, 'utf8')); } catch (e) {
      throw new Error(`${f} ${existsSync(f) ? 'is unreadable' : 'is missing'} (${e.message.split('\n')[0]}) — the reskin publish rule can't be checked (${what}); nothing was sent`);
    }
  };
  const stateFile = path.join(dir, 'state.json');
  if (!existsSync(stateFile)) return holds;
  const state = read(stateFile, 'state');
  if (state?.flow !== 'reskin') return holds;
  const rows = read(path.join(dir, 'rollout', 'coverage', 'pages.json'), 'web path → slug').pages || [];
  const ledgerFile = path.join(dir, 'reskin', 'ledger.json');
  const ledger = existsSync(ledgerFile) ? read(ledgerFile, 'sibling gates') : null;
  const figma = isFigmaReskin(state);
  const statePages = new Set(state.pages.map((p) => p.slug));
  if (figma) {
    const listed = new Set(rows.filter((r) => r?.slug && r.path).map((r) => r.slug));
    const missing = state.pages.filter((p) => p.status === 'migrated' && !listed.has(p.slug)).map((p) => p.slug);
    if (missing.length) throw new Error(`reskin coverage has no delivery path for ${missing.join(', ')} — regenerate coverage before publishing`);
  }
  const stamp = figma ? (await loadSibling('reskin', 'deployed/stamp.mjs')).codeStamp : null;
  const revision = stamp?.(path.dirname(path.resolve(dir)));
  for (const row of rows) {
    if (!row?.slug || !row.path) continue;
    // Under Figma the page's own preview is measured by deployOne on this upload, so it is not required yet here.
    const r = reskinPublishable(ledger, state, row.slug, { codeStamp: revision, previewPending: true });
    if (!r.ok) holds.set(pathKey(row.path), { held: `${row.slug}: ${r.reason}` });
    else if (figma && statePages.has(row.slug)) holds.set(pathKey(row.path), { checkPreview: { slug: row.slug, revision, stamp, ledgerFile, state } });
  }
  return holds;
}

async function walkHtml(dir, base = dir) {
  const out = [];
  for (const name of await readdir(dir)) {
    const full = path.join(dir, name);
    const s = await stat(full);
    if (s.isDirectory()) out.push(...(await walkHtml(full, base)));
    else if (name.endsWith('.html')) {
      out.push({ file: full, webPath: documentPath(path.relative(base, full)) }); // lib/paths.mjs: a/index.html → /a/index
    }
  }
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RETRYABLE = new Set([0, 408, 425, 429, 500, 502, 503, 504]);
// The admin calls also retry a 401: a valid token can be answered 401 under a concurrent burst (recorded
// on the media uploader — a whole first burst at concurrency 4, while a lone sequential PUT went through).
// A 401 that survives every retry is the token, not the page — deployOne turns it into the batch halt.
const ADMIN_RETRYABLE = new Set([...RETRYABLE, 401]);

async function call(method, url, { token, body } = {}, { retries = 4, backoffMs = 500, retryStatuses = ADMIN_RETRYABLE } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    let status = 0;
    let text = '';
    try {
      const res = await fetch(url, { method, headers: { Authorization: `Bearer ${token}` }, body });
      status = res.status;
      // The admin API puts the REASON of a 4xx in the `x-error` header, not the body ("… N of 200 images":
      // the DA pipeline caps a document at 200 images — long grids ride /fragments/ documents; #125).
      const xErr = status >= 400 ? (res.headers.get('x-error') || '') : '';
      text = status >= 400 ? `${(await res.text()).slice(0, 200)}${xErr ? ` [x-error: ${xErr.slice(0, 200)}]` : ''}` : '';
    } catch (err) {
      status = 0;
      text = String(err.message || err);
    }
    if (status > 0 && status < 400) return { status, text: '', attempts: attempt + 1 };
    if (retryStatuses.has(status) && attempt < retries) {
      await sleep(Math.min(15000, backoffMs * 2 ** attempt) + attempt * 137); // capped backoff + deterministic jitter
      continue;
    }
    return { status, text, attempts: attempt + 1 };
  }
}
// A step landed only on a 2xx or 3xx: status 0 is a transport failure that outlasted its retries, not a success.
const stepFailed = (r) => r.status === 0 || r.status >= 400;

async function deliveredOk({ org, repo, branch, webPath, tld = 'aem.live' }) {
  // admin 200 != delivered; GET the rendered .plain.html on the delivery tree
  // (live = aem.live; preview-only = aem.page).
  const origin = VERIFY_ORIGIN || `https://${branch}--${repo}--${org}.${tld}`;
  const url = `${origin}${webPath}.plain.html`;
  try {
    const res = await fetch(url, { headers: { 'accept-encoding': 'gzip' } });
    if (res.status !== 200) return { ok: false, why: `plain.html ${res.status}` };
    const html = await res.text();
    if (html.includes('about:error')) return { ok: false, why: 'about:error in delivered html' };
    return { ok: true };
  } catch (err) {
    return { ok: false, why: String(err.message || err) };
  }
}

// Returns { rec, halt }: `halt` is null on a normal outcome (rec.status is live / previewed / *-fail) and
// { step, attempts } when a 401 persisted through its retries — then rec.status is left as it was.
async function deployOne(page, args, ledger, logLine) {
  const { org, repo, branch, token } = args;
  // A page the reskin publish rule refuses is previewed only — never published — and keeps the reason.
  let publish = args.publish && !page.held;
  const enc = encodeURI(page.webPath);
  const rec = ledger[page.webPath] || (ledger[page.webPath] = { status: 'pending', attempts: 0 });
  const wasLive = rec.status === 'live';
  rec.attempts += 1;
  rec.ts = new Date().toISOString();
  const tokenHalt = async (step, r) => {
    // A 401 that survived every retry is the token, not this page: the status is kept (never *-fail),
    // the log records the halt, and the same command resumes exactly here once the token is fresh.
    await logLine({ path: page.webPath, step, status: 401, attempts: r.attempts, halt: true });
    return { rec, halt: { step, attempts: r.attempts } };
  };

  // 1. PUT body fragment (multipart, field name MUST be `data`, type text/html)
  const buf = await readFile(page.file);
  const fd = new FormData();
  fd.append('data', new Blob([buf], { type: 'text/html' }), path.basename(page.file));
  const put = await call('PUT', `${DA_SRC}/${org}/${repo}${enc}.html`, { token, body: fd }, args);
  if (put.status === 401) return tokenHalt('put', put);
  rec.put = put.status;
  if (stepFailed(put)) {
    rec.status = 'put-fail';
    rec.lastError = `PUT ${put.status} ${put.text}`;
    await logLine({ path: page.webPath, step: 'put', status: put.status, text: put.text, attempts: put.attempts });
    return { rec, halt: null };
  }

  // 2. preview (path WITHOUT extension; ref = code branch)
  const prev = await call('POST', `${ADMIN}/preview/${org}/${repo}/${branch}${enc}`, { token }, args);
  if (prev.status === 401) return tokenHalt('preview', prev);
  rec.preview = prev.status;
  if (stepFailed(prev)) {
    rec.status = 'preview-fail';
    rec.lastError = `preview ${prev.status} ${prev.text}`;
    await logLine({ path: page.webPath, step: 'preview', status: prev.status, text: prev.text, attempts: prev.attempts });
    return { rec, halt: null };
  }

  // Measure the exact preview produced by this upload, not an archetype's or a previous preview, and record it as the
  // page's own preview evidence (reskin-ledger.mjs applyPreview): a FAIL is a repair round, and may hold the page.
  if (page.checkPreview) {
    const { slug, revision, stamp, ledgerFile, state } = page.checkPreview;
    const origin = VERIFY_ORIGIN || `https://${branch}--${repo}--${org}.aem.page`;
    const url = `${origin}${enc}`;
    let problem = null;
    try {
      const { runSanity, sanityLines } = await loadSibling('reskin', 'deployed/sanity.mjs');
      const result = await runSanity({ dir: args.stardust, slug, preview: { url }, reskinPage: page.file, publishCheck: true });
      const detail = () => sanityLines(result).join(' ').replace(/\s+/g, ' ').slice(0, 360);
      if (stamp(path.dirname(path.resolve(args.stardust))) !== revision || !buf.equals(await readFile(page.file))) {
        problem = `${slug}: content or EDS code changed during preview sanity; re-run the gates`;
      } else if (result.verdict === 'PASS' || result.verdict === 'FAIL') {
        const verdict = result.verdict === 'PASS' && result.exit === 0 ? 'PASS' : 'FAIL';
        const sig = (result.rows || []).filter((r) => r.status !== 'PASS').map((r) => `${r.check}@${r.width}:${r.status}:${r.value}`).sort().join('\n');
        const { applyPreview, updateLedger } = await loadSibling('reskin', 'reskin-ledger.mjs');
        const contentSha = createHash('sha256').update(buf).digest('hex').slice(0, 16);
        const at = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
        const next = updateLedger(ledgerFile, (l) => applyPreview(l, { state, slug, verdict, sig, detail: verdict === 'PASS' ? null : detail(), codeStamp: revision, contentSha, url, at }));
        const entry = next.pages[slug];
        if (verdict !== 'PASS') problem = `${slug}: preview sanity ${detail()}${entry.migratedStatus === 'held' ? ` — held: ${entry.migratedHeld.reason}` : ' — fix it and re-gate (reskin-ledger.mjs record --stage migrated)'}`;
      } else {
        problem = `${slug}: preview sanity ${detail()}`;
      }
    } catch (e) {
      problem = `${slug}: preview sanity did not complete or was not recorded (${String(e.message).split('\n')[0]})`;
    }
    if (args.publish && problem) page.held = problem;
    if (problem && !args.publish) rec.previewSanity = problem; else delete rec.previewSanity;
    publish = args.publish && !page.held;
  }

  // 3. publish to live (query-index builds against the LIVE tree — #2)
  if (publish) {
    const live = await call('POST', `${ADMIN}/live/${org}/${repo}/${branch}${enc}`, { token }, args);
    if (live.status === 401) return tokenHalt('live', live);
    rec.live = live.status;
    if (stepFailed(live)) {
      rec.status = 'live-fail';
      rec.lastError = `live ${live.status} ${live.text}`;
      await logLine({ path: page.webPath, step: 'live', status: live.status, text: live.text, attempts: live.attempts });
      return { rec, halt: null };
    }
  }

  // 4. verify delivery (admin 200 != delivered)
  const v = await deliveredOk({ org, repo, branch, webPath: page.webPath, tld: publish ? 'aem.live' : 'aem.page' });
  rec.verify = v.ok ? 'ok' : v.why;
  rec.status = v.ok ? (publish ? 'live' : 'previewed') : 'verify-fail';
  if (!v.ok) rec.lastError = v.why;
  if (page.held) rec.held = page.held; else delete rec.held;
  // Holding never unpublishes: an earlier live copy keeps serving until the owner decides to unpublish it.
  delete rec.staleLive;
  if (page.held && args.publish && (wasLive || (!VERIFY_ORIGIN && (await deliveredOk({ org, repo, branch, webPath: page.webPath })).ok))) rec.staleLive = true;
  await logLine({ path: page.webPath, step: 'verify', ok: v.ok, why: v.why, ...(page.held ? { held: page.held } : {}), ...(rec.staleLive ? { staleLive: true } : {}) });
  return { rec, halt: null };
}

// `stop()` is consulted before each new item: a halted batch starts nothing new while the workers
// already inside `worker` finish their item.
async function pool(items, n, worker, stop = () => false) {
  const q = [...items];
  const run = async () => { while (q.length && !stop()) await worker(q.shift()); };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, run));
}

async function main() {
  const args = parseArgs(process.argv);
  // Preflight: an expired JWT never reaches the network — not even the already-live check below.
  // Anything that is not a JWT with an exp is simply tried.
  const exp = jwtExpiry(args.token);
  if (exp !== null && exp * 1000 <= Date.now()) {
    const ago = Math.max(1, Math.round((Date.now() - exp * 1000) / 60000));
    console.error(`[deploy-batch] ${tokenLabel(args)} is expired — its exp claim is ${new Date(exp * 1000).toISOString()} (${ago} min ago); nothing was sent. Refresh it and re-run: ${rerunCommand(args)}`);
    process.exit(TOKEN_EXIT);
  }
  let pages = await walkHtml(args.content);
  const want = args.paths && new Set((await readFile(args.paths, 'utf8')).split('\n').map((s) => s.trim()).filter(Boolean)
    .map((p) => (p.startsWith('/') ? p : `/${p}`)));
  if (want) pages = pages.filter((p) => want.has(p.webPath));
  // The publish guard, before any request: a caller that forgets it cannot send an older document. It throws when
  // an extend pass is open and its guard is missing.
  const guard = publishGuard(args.content);
  if (guard) {
    // the requested paths, not the files found: a path whose file is absent is still a request for an older document
    const refused = want ? [...want].filter((p) => !guard.allow.has(p)) : [];
    if (refused.length) throw new Error(`${guard.file} does not list ${refused.join(', ')} (named in --paths) — nothing was sent; an extend pass sends only its own documents`);
    const held = pages.filter((p) => !guard.allow.has(p.webPath));
    if (held.length) console.error(`[deploy-batch] ${guard.file}: ${held.length} document(s) it does not list are held — not sent`);
    pages = pages.filter((p) => guard.allow.has(p.webPath));
  }
  // Publish: the reskin rule holds pages, failing closed. Preview only: nothing is held, but a Figma page's own
  // preview is still measured and recorded, since rollout marks it deployed after preview.
  let holds = new Map();
  try { holds = await reskinHolds(args.stardust); } catch (e) {
    console.error(`[deploy-batch] ${e.message}`);
    if (args.publish) process.exit(2);
    console.error('[deploy-batch] preview only: continuing without recording preview evidence');
  }
  for (const p of pages) {
    const gate = holds.get(pathKey(p.webPath));
    if (gate && (args.publish || gate.checkPreview)) Object.assign(p, gate);
  }
  const ledger = (!args.force && existsSync(args.ledger))
    ? JSON.parse(await readFile(args.ledger, 'utf8')) : {};

  // Skip pages already live AND still delivering 200. A Figma page is rechecked rather than trusting a
  // previous run's unversioned delivery record.
  const todo = [];
  let skipped = 0;
  for (const p of pages) {
    const rec = ledger[p.webPath];
    if (!args.force && !p.held && !p.checkPreview && rec?.status === 'live') {
      const v = await deliveredOk({ ...args, webPath: p.webPath });
      if (v.ok) { skipped += 1; continue; }
    }
    todo.push(p);
  }

  // Shared file: lock + re-read + merge (this run's rows win) + tmp/rename, so a second batch or a
  // kill mid-write never loses rows or leaves a ledger the next run refuses to parse.
  const persist = async () => {
    try { mergeLedger(args.ledger, ledger, { onBad: (e) => console.error(`[deploy-batch] ledger on disk unreadable (${e.message}) — this run's rows are written over it`) }); }
    catch (e) { console.error(`[deploy-batch] ${e.message}`); }
  };
  const logLine = async (o) => appendFile(args.log, `${JSON.stringify({ t: new Date().toISOString(), ...o })}\n`);

  console.error(`[deploy-batch] ${pages.length} pages, ${skipped} already live, ${todo.length} to drive (concurrency ${args.concurrency}, publish=${args.publish})`);
  let done = 0;
  let halted = null; // { path, step, attempts } — the first page whose 401 persisted through its retries
  const results = [];
  await pool(todo, args.concurrency, async (p) => {
    const { rec, halt } = await deployOne(p, args, ledger, logLine);
    done += 1;
    results.push({ path: p.webPath, rec, halt });
    if (halt) {
      console.error(`[${done}/${todo.length}] HALT ${p.webPath} (${halt.step} 401 after ${halt.attempts} attempt${halt.attempts === 1 ? '' : 's'} — status kept ${rec.status}, not failed)`);
      if (!halted) { halted = { path: p.webPath, ...halt }; await persist(); }
      return;
    }
    const ok = rec.status === 'live' || rec.status === 'previewed';
    const tag = ok && rec.held ? 'HELD' : ok ? 'OK  ' : 'FAIL';
    console.error(`[${done}/${todo.length}] ${tag} ${p.webPath} (${rec.status}${ok && rec.held ? ' — not published' : ''})`);
    if (done % 5 === 0) await persist();
  }, () => halted !== null);
  await persist();

  if (halted) {
    // The token halt: pages that finished are in the ledger (ok or failed on their own account), the
    // halted page(s) and the pages never started keep their status — the same command resumes them.
    const isOk = (r) => r.rec.status === 'live' || r.rec.status === 'previewed';
    const okCount = results.filter((r) => !r.halt && isOk(r)).length;
    const failedRows = results.filter((r) => !r.halt && !isOk(r));
    const left = todo.length - okCount - failedRows.length;
    console.error(`[deploy-batch] halted on a 401. ${okCount} ok, ${failedRows.length} failed, ${left} left for the re-run (the halted page and the pages not started keep their status; the ledger resumes them).`);
    if (failedRows.length) {
      console.error('FAILS (not the token — the same re-run re-drives them):');
      for (const r of failedRows) console.error(`  ${r.path}  ${r.rec.status}  ${r.rec.lastError || ''}`);
    }
    console.error(`HALT ${halted.path} 401 after ${halted.attempts} attempt${halted.attempts === 1 ? '' : 's'} — ${refreshHint(args)} and re-run: ${rerunCommand(args)}`);
    process.exit(TOKEN_EXIT);
  }

  const fails = Object.entries(ledger).filter(([, r]) => !['live', 'previewed'].includes(r.status));
  const held = results.filter((r) => r.rec.held && r.rec.status === 'previewed');
  const heldNote = held.length ? `, ${held.length} held (previewed, not published — the reskin publish rule)` : '';
  console.error(`[deploy-batch] done. ${todo.length - fails.length - held.length} ok, ${fails.length} failed${heldNote}.`);
  for (const r of held) console.error(`HELD ${r.path} — ${r.rec.held}${r.rec.staleLive ? ' — an earlier version is still live on aem.live; unpublishing it is the owner\'s decision' : ''}`);
  // Preview only: the pages are previewed; a failing own preview is recorded in the reskin ledger and blocks publish.
  for (const r of results) if (r.rec.previewSanity) console.error(`PREVIEW SANITY ${r.path} — ${r.rec.previewSanity}`);
  if (fails.length) {
    console.error('FAILS (re-run the same command to re-drive — succeeded pages are skipped):');
    for (const [p, r] of fails) console.error(`  ${p}  ${r.status}  ${r.lastError || ''}`);
    process.exit(1);
  }
  if (held.length) process.exit(1);
}

main().catch((e) => { console.error(`[deploy-batch] fatal: ${e.message}`); process.exit(2); });
