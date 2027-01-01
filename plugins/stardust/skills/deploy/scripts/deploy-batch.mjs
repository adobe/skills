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
 * Exit codes: 0 every page live (previewed with --no-publish); 1 some pages
 *   failed for a reason other than a 401 or a 429, a file that cannot be read included
 *   (put-fail; re-run the same command to re-drive them — succeeded pages are skipped);
 *   2 usage error or fatal (a log that cannot be written: the rows changed so far are saved,
 *   and the re-run sends a page that had not landed); 3 token halt
 *   (expired JWT before any request, or a 401 that persisted through its
 *   retries — refresh the token and re-run the same command); 4 a 429 that
 *   persisted at the delivered check: the batch halted, or some pages were left unchecked
 *   (429 policy), failed pages or not.
 *   A batch halted by both a 401 and a 429 exits 3: both HALT lines are printed, the
 *   token one last.
 *
 * 429 policy for the delivered check (#163): it goes through the paced fetch for the delivery hosts
 *   (skills/stardust/scripts/lib/eds-fetch.mjs: 100 requests per second per host, STARDUST_EDS_RPS sets it; a 429
 *   holds the host, then retries). A 429 that outlasts the retries halts the batch the way a 401 does, when the host
 *   is blocked or the page was just sent, with one stderr line and exit 4:
 *     HALT <path> 429 — the delivery host answered 429 through every retry; nothing is wrong with the page. …
 *   On the checks before any page is sent (already live, verifyPending), nothing is recorded: the re-run is the run
 *   that would have been (a page edited since it went live still needs --force, as without a 429). There, a 429
 *   for a page while the delivery host is not blocked (that page alone, or a redirect to a host that refuses) halts
 *   nothing: its row is kept, the other pages are sent, one line names it at the end or before a halt, and the
 *   exit is 4.
 *   After a page's live step, the page keeps its ledger status (never verify-fail) and gets `verifyPending`
 *   { sha, org, repo, branch, tld }:
 *   the re-run, with --force too, checks it again first and marks it live without sending it again. It is sent again
 *   when its file or the target (--org, --repo, --branch, --no-publish) changed, whatever its status says, or when
 *   the check fails. Wait, then re-run the same command.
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
 *     --content content [--paths list.txt] [--concurrency 4] [--no-publish] \
 *     [--force] [--ledger path] [--log path] [--retries 4] [--backoff-ms 500] \
 *     [--token-env DA_TOKEN | --token-file <path>]
 *
 * --content   dir of *.html body-fragment files (default: content). Each file's
 *             path relative to this dir, minus .html, is its DA/web path.
 * --paths     optional newline-delimited file of web paths (no extension) to
 *             restrict the run to a subset (re-drive only these).
 * --no-publish  preview only; do not POST /live/ (query-index won't build — see #2).
 * --force     ignore the ledger; re-drive every page. Two exceptions: a page a 429 halted
 *             after its last step, unchanged, is checked and not sent again (429 policy
 *             above); a page's row keeps its status until the page lands, and is
 *             not touched when the batch halts before the page starts. A damaged
 *             ledger is read as empty, with a warning.
 *             A batch of more than 150 pages goes on where it stopped: a page it sent within the last
 *             24 h, its file and the target unchanged, is checked on the delivery tree and not sent
 *             again (`forced` in its row). Once the batch has ended without a failure, the next
 *             --force sends every page again.
 *
 * Deadline: answers run-bg.mjs's question (run-bg:deadline-hint) with a limit by number of
 * documents: 900 s up to 150, above that 4 s for each.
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
 *   DEPLOY_EDS_BACKOFF_MS each of the four waits after a 429 from the delivered origin (default 2, 5, 15, 30 s)
 *
 * No external deps — uses Node's global fetch/FormData/Blob (Node 18+).
 */
import { readFile, appendFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { mergeLedger, readLedger } from './file-lock.mjs';
import { publishGuard } from './publish-guard.mjs';
await import(new URL('../../stardust/scripts/printed.mjs', import.meta.url)).catch(() => import(new URL('../stardust/printed.mjs', import.meta.url))).then((m) => m.count(import.meta.url), () => {}); // how much this call prints

// The shared rules (contracts.mjs) live beside browser.mjs in the master skill's scripts dir: the plugin tree or the Setup step 7 copy.
const CONTRACTS = ['../../stardust/scripts/contracts.mjs', '../stardust/contracts.mjs']
  .map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u));
if (!CONTRACTS) {
  console.error('deploy-batch: contracts.mjs not found (looked in ../../stardust/scripts/ and ../stardust/). Copy the master skill\'s scripts dir to stardust/scripts/stardust/ (skills/stardust/SKILL.md § Setup).');
  process.exit(1);
}
const { documentPath, daTokenSource, readDaToken, jwtExpiry, edsFetcher, RATE_LIMITED, LARGE, batchSeconds } = await import(CONTRACTS.href);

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
const EDS_BACKOFF_MS = Number(process.env.DEPLOY_EDS_BACKOFF_MS) || 0;
const TOKEN_EXIT = 3;
const RATE_EXIT = 4;

function parseArgs(argv) {
  const a = { content: 'content', concurrency: 4, publish: true, force: false, retries: 4, backoffMs: 500 };
  for (let i = 2; i < argv.length; i += 1) {
    const k = argv[i];
    const next = () => argv[(i += 1)];
    if (k === '--org') a.org = next();
    else if (k === '--repo') a.repo = next();
    else if (k === '--branch') a.branch = next();
    else if (k === '--content') a.content = next();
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
  // one paced fetcher for the delivered check (STARDUST_EDS_RPS); a value that is not usable is a usage error
  a.eds = edsFetcher(EDS_BACKOFF_MS ? { backoffMs: Array(4).fill(EDS_BACKOFF_MS) } : {});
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
/** A page the same forced batch has sent: the same bytes, the same target, within a day. */
const sentBefore = (rec, buf, args) => Boolean(rec && rec.forced) && ['live', 'previewed'].includes(rec.status) && !rec.sendPending
  && Date.now() - Date.parse(rec.ts) < 86400000 && samePending(rec.forced, pendingFor(buf, args));
// The exact command to re-run once the token is fresh: same script, same arguments (the token itself is
// never on the command line — it comes from the environment variable, or from the --token-file path).
// Same helpers as da-media-upload.
const shellQuote = (s) => (/^[A-Za-z0-9_./:=@%+,-]+$/.test(s) ? s : `'${s.replace(/'/g, "'\\''")}'`);
// The rate-limit halt keeps the token as it is: the same command, nothing to refresh.
const rerunPlain = () => `node ${process.argv.slice(1).map(shellQuote).join(' ')}`;
const RATE_HINT = 'the delivery host answered 429 through every retry; nothing is wrong with the page. Wait 10 minutes, then re-run';
const nameRefused = (refused) => { if (refused.length) console.error(`[deploy-batch] ${refused.length} page(s) not checked after a 429, kept as they were: ${refused.join(', ')}`); };
// The halt before any page is sent (the already-live and verifyPending checks): nothing to persist yet.
const haltOn429 = (webPath, refused) => { nameRefused(refused); console.error(`HALT ${webPath} 429 — ${RATE_HINT}: ${rerunPlain()}`); process.exit(RATE_EXIT); };
const rerunCommand = (a) => (a.tokenFile
  ? `node ${process.argv.slice(1).map(shellQuote).join(' ')}   (after writing the fresh token to ${a.tokenFile})`
  : `${a.tokenEnv}=<fresh token> node ${process.argv.slice(1).map(shellQuote).join(' ')}`);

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
// What a page's delivered check stands for: its file's bytes and where it was sent (org, repo, branch, tree).
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const pendingFor = (buf, { org, repo, branch, publish }) => ({ sha: sha(buf), org, repo, branch, tld: publish ? 'aem.live' : 'aem.page' });
const samePending = (a, b) => Boolean(a && b) && ['sha', 'org', 'repo', 'branch', 'tld'].every((k) => a[k] === b[k]);

// The delivered check goes through the paced delivery-host fetch (lib/eds-fetch.mjs): one pace per host for the
// whole batch. A 429 that outlasts its retries is `rateLimited`, never the page's failure; `blocked` when the
// delivery host itself is blocked, not when this page alone, or the host it redirects to, refuses.
async function deliveredOk({ org, repo, branch, webPath, tld = 'aem.live', eds }) {
  // admin 200 != delivered; GET the rendered .plain.html on the delivery tree
  // (live = aem.live; preview-only = aem.page).
  const origin = VERIFY_ORIGIN || `https://${branch}--${repo}--${org}.${tld}`;
  const url = `${origin}${webPath}.plain.html`;
  try {
    const res = await eds(url, { headers: { 'accept-encoding': 'gzip' } });
    if (res === RATE_LIMITED) return { ok: false, rateLimited: true, blocked: eds.blocked(url), why: 'plain.html 429' };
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
  const { org, repo, branch, token, publish } = args;
  const enc = encodeURI(page.webPath);
  const rec = ledger[page.webPath] || (ledger[page.webPath] = { status: 'pending', attempts: 0 });
  rec.attempts += 1;
  // a live row whose page is being sent again no longer vouches for it until the admin steps land: a halt on the way
  // (401, 429 elsewhere, a failed step) leaves it owed, and the re-run sends it instead of skipping it as live
  if (rec.status === 'live') rec.sendPending = true;
  delete rec.forced; // it stood for the send before this one
  rec.ts = new Date().toISOString();
  const tokenHalt = async (step, r) => {
    // A 401 that survived every retry is the token, not this page: the status is kept (never *-fail),
    // the log records the halt, and the same command resumes exactly here once the token is fresh.
    await logLine({ path: page.webPath, step, status: 401, attempts: r.attempts, halt: true });
    return { rec, halt: { step, attempts: r.attempts } };
  };

  // 1. PUT body fragment (multipart, field name MUST be `data`, type text/html)
  let buf;
  try { buf = await readFile(page.file); } catch (e) {
    // the file is this page's own problem: it fails alone (nothing was sent), and the re-run sends it
    Object.assign(rec, { status: 'put-fail', lastError: `read ${e.message}` });
    await logLine({ path: page.webPath, step: 'read', text: e.message });
    return { rec, halt: null };
  }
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

  delete rec.sendPending; // every admin step landed: what remains is the delivered check
  // 4. verify delivery (admin 200 != delivered)
  const v = await deliveredOk({ org, repo, branch, webPath: page.webPath, tld: publish ? 'aem.live' : 'aem.page', eds: args.eds });
  if (v.rateLimited) {
    // the delivery host's rate limit, not this page: the status is kept (never verify-fail), the batch halts. The page
    // was sent: verifyPending lets the re-run check it again instead of sending it again.
    rec.verifyPending = pendingFor(buf, args);
    await logLine({ path: page.webPath, step: 'verify', status: 429, halt: true });
    return { rec, halt: { step: 'verify', status: 429 } };
  }
  delete rec.verifyPending;
  rec.verify = v.ok ? 'ok' : v.why;
  rec.status = v.ok ? (publish ? 'live' : 'previewed') : 'verify-fail';
  if (!v.ok) rec.lastError = v.why;
  else if (args.goesOn) rec.forced = pendingFor(buf, args); // a forced batch that is stopped goes on behind this page
  await logLine({ path: page.webPath, step: 'verify', ok: v.ok, why: v.why });
  return { rec, halt: null };
}

// `stop()` is consulted before each new item: a halted batch starts nothing new while the workers
// already inside `worker` finish their item.
async function pool(items, n, worker, stop = () => false) {
  const q = [...items];
  const run = async () => { while (q.length && !stop()) await worker(q.shift()); };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, run));
}

// run-bg.mjs asks how long this batch may take (run-bg:deadline-hint): by the number of its documents, nothing is sent
async function hint() {
  const arg = (n) => { const i = process.argv.indexOf(n); return i < 0 ? null : process.argv[i + 1]; };
  const list = arg('--paths') ? readFileSync(arg('--paths'), 'utf8').split('\n').filter((l) => l.trim()) : await walkHtml(arg('--content') || 'content');
  console.log(String(batchSeconds(list.length, +arg('--concurrency') || 4)));
}

async function main() {
  if (process.argv.includes('--deadline-hint')) { await hint(); return; }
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
  args.goesOn = args.force && pages.length > LARGE;
  // --force reads the ledger only for its verifyPending records and the rows' status: a damaged one is empty.
  const disk = args.force
    ? readLedger(args.ledger, (e) => console.error(`[deploy-batch] ledger ${args.ledger} unreadable (${e.message}) — read as empty: every page is sent`))
    : (existsSync(args.ledger) ? JSON.parse(await readFile(args.ledger, 'utf8')) : {});
  // --force starts a page's row over when its worker starts (forcedRow), never before: a row of a page the batch does
  // not reach, or does not send, is not touched (mergeLedger keeps it from disk).
  const ledger = args.force ? {} : disk;
  // the fresh row keeps the status: live stays live through a halt (deployOne marks it owed a send until it lands)
  const forcedRow = (webPath) => {
    if (!ledger[webPath] && disk[webPath]) ledger[webPath] = { status: disk[webPath].status, attempts: 0 };
  };

  // Skip pages already live AND still delivering 200 (verify, don't trust the ledger blindly).
  const todo = [];
  let skipped = 0;
  let resumed = 0;
  let sent = 0; // by this forced batch, before it was stopped
  const refused = []; // pages answered 429 while the delivery host is not blocked: not checked, their rows kept
  const changed = new Set(); // the pages whose rows this run changed since its last save: any other row may be another batch's by now
  for (const p of pages) {
    // A page a 429 halted after its last step carries verifyPending: when it stands for this file and this target, the
    // page is checked again and never sent again, with --force too (the same bytes to the same place). When it does
    // not, the page is sent, whatever its status says (#1016).
    const pending = disk[p.webPath] && disk[p.webPath].verifyPending;
    if (pending) {
      const buf = await readFile(p.file).catch(() => null); // unreadable: stale too, and deployOne fails the page
      if (!buf || !samePending(pending, pendingFor(buf, args))) {
        // stale: the record goes now, so it can never vouch for other bytes later, and the row is owed a send until the
        // page's admin steps land, through any halt before or during its send
        if (ledger[p.webPath]) { delete ledger[p.webPath].verifyPending; ledger[p.webPath].sendPending = true; changed.add(p.webPath); }
        todo.push(p); continue;
      }
      const v = await deliveredOk({ ...args, webPath: p.webPath, tld: pending.tld });
      if (v.blocked) haltOn429(p.webPath, refused);
      if (v.rateLimited) { refused.push(p.webPath); continue; }
      if (!v.ok) { todo.push(p); continue; }
      const rec = (ledger[p.webPath] = { ...disk[p.webPath], status: args.publish ? 'live' : 'previewed', verify: 'ok', ts: new Date().toISOString() });
      delete rec.verifyPending; // the page is delivered: nothing is owed, a send (sendPending) included
      delete rec.sendPending;
      changed.add(p.webPath);
      resumed += 1; continue;
    }
    if (args.goesOn && disk[p.webPath] && disk[p.webPath].forced) {
      const buf = await readFile(p.file).catch(() => null);
      if (buf && sentBefore(disk[p.webPath], buf, args)) {
        const v = await deliveredOk({ ...args, webPath: p.webPath, tld: args.publish ? 'aem.live' : 'aem.page' });
        if (v.blocked) haltOn429(p.webPath, refused);
        if (v.rateLimited) { refused.push(p.webPath); continue; }
        if (v.ok) { sent += 1; continue; }
      }
    }
    const rec = ledger[p.webPath];
    if (!args.force && rec && rec.status === 'live' && !rec.sendPending) {
      const v = await deliveredOk({ ...args, webPath: p.webPath, tld: args.publish ? 'aem.live' : 'aem.page' });
      if (v.blocked) haltOn429(p.webPath, refused);
      if (v.rateLimited) { refused.push(p.webPath); continue; }
      if (v.ok) { skipped += 1; continue; }
    }
    todo.push(p);
  }

  // Shared file: lock + re-read + merge (the rows this run changed win) + tmp/rename, so a second batch or a
  // kill mid-write never loses rows or leaves a ledger the next run refuses to parse.
  const persist = async () => {
    const own = Object.fromEntries([...changed].map((p) => [p, ledger[p]]));
    try { mergeLedger(args.ledger, own, { onBad: (e) => {
      Object.assign(own, disk, ledger); // nothing on disk to merge with: the rows as read at start, the changed ones on top
      console.error(`[deploy-batch] ledger on disk unreadable (${e.message}) — every row this run read or changed is written over it`);
    } }); changed.clear(); } // only once saved: after an error the next save writes these rows too
    catch (e) { console.error(`[deploy-batch] ${e.message}`); }
  };
  const logLine = async (o) => appendFile(args.log, `${JSON.stringify({ t: new Date().toISOString(), ...o })}\n`);

  if (resumed) await persist();
  console.error(`[deploy-batch] ${pages.length} pages, ${skipped} already live, ${resumed ? `${resumed} checked after a 429 halt, ` : ''}${sent ? `${sent} sent before this batch was stopped, ` : ''}${todo.length} to drive (concurrency ${args.concurrency}, publish=${args.publish})`);
  let done = 0;
  // the first page of each kind of halt: a 401 that persisted through its retries (token), a 429 that did (rate)
  const halted = { token: null, rate: null };
  const isHalted = () => Boolean(halted.token || halted.rate);
  const results = [];
  await pool(todo, args.concurrency, async (p) => {
    if (args.force) forcedRow(p.webPath);
    changed.add(p.webPath);
    const { rec, halt } = await deployOne(p, args, ledger, logLine);
    changed.add(p.webPath); // again: a save for another page while this one was in flight cleared it, before its result
    done += 1;
    results.push({ path: p.webPath, rec, halt });
    if (halt) {
      const why = halt.status === 429 ? `${halt.step} 429: the delivery host is rate-limiting` : `${halt.step} 401 after ${halt.attempts} attempt${halt.attempts === 1 ? '' : 's'}`;
      console.error(`[${done}/${todo.length}] HALT ${p.webPath} (${why} — status kept ${rec.status}, not failed)`);
      const kind = halt.status === 429 ? 'rate' : 'token';
      if (!halted[kind]) { const first = !isHalted(); halted[kind] = { path: p.webPath, ...halt }; if (first) await persist(); }
      return;
    }
    const ok = rec.status === 'live' || rec.status === 'previewed';
    console.error(`[${done}/${todo.length}] ${ok ? 'OK  ' : 'FAIL'} ${p.webPath} (${rec.status})`);
    if (done % 5 === 0) await persist();
  }, isHalted).catch(async (e) => { await persist(); throw e; }); // not one page's error (the log): fatal, the rows saved first
  await persist();
  nameRefused(refused);

  if (isHalted()) {
    // A halt: pages that finished are in the ledger (ok or failed on their own account), the
    // halted page(s) and the pages never started keep their status — the same command resumes them.
    // Both kinds in one batch: the token halt decides (exit 3, refresh first), and the 429 line is printed before
    // it, so the one re-run after the refresh finds the host answering again or halts on its 429 then.
    const isOk = (r) => r.rec.status === 'live' || r.rec.status === 'previewed';
    const okCount = results.filter((r) => !r.halt && isOk(r)).length;
    const failedRows = results.filter((r) => !r.halt && !isOk(r));
    const left = todo.length - okCount - failedRows.length;
    const kinds = [halted.token && '401', halted.rate && '429'].filter(Boolean).join(' and a ');
    console.error(`[deploy-batch] halted on a ${kinds}. ${okCount} ok, ${failedRows.length} failed, ${left} left for the re-run (the halted page and the pages not started keep their status; the ledger resumes them).`);
    if (failedRows.length) {
      console.error(`FAILS (not the ${halted.token ? 'token' : '429'} — the same re-run re-drives them):`);
      for (const r of failedRows) console.error(`  ${r.path}  ${r.rec.status}  ${r.rec.lastError || ''}`);
    }
    if (halted.rate) console.error(`HALT ${halted.rate.path} 429 — ${RATE_HINT}: ${rerunPlain()}`);
    if (!halted.token) process.exit(RATE_EXIT);
    const t = halted.token;
    console.error(`HALT ${t.path} 401 after ${t.attempts} attempt${t.attempts === 1 ? '' : 's'} — ${refreshHint(args)} and re-run: ${rerunCommand(args)}`);
    process.exit(TOKEN_EXIT);
  }

  // this run's pages only: a row of a page outside --paths (or the publish guard) is not this run's failure (#1017)
  const mine = new Set(pages.map((p) => p.webPath).filter((p) => !refused.includes(p)));
  const fails = Object.entries(ledger).filter(([p, r]) => mine.has(p) && !['live', 'previewed'].includes(r.status));
  console.error(`[deploy-batch] done. ${todo.length - fails.length} ok, ${fails.length} failed.`);
  if (fails.length) {
    console.error('FAILS (re-run the same command to re-drive — succeeded pages are skipped):');
    for (const [p, r] of fails) console.error(`  ${p}  ${r.status}  ${r.lastError || ''}`);
  }
  if (args.goesOn && !fails.length && !refused.length) { // the batch is whole: the next --force is another one
    const now = readLedger(args.ledger);
    for (const { webPath } of pages) if (now[webPath] && now[webPath].forced) { ledger[webPath] = { ...now[webPath] }; delete ledger[webPath].forced; changed.add(webPath); }
    await persist();
  }
  if (refused.length) { console.error(`[deploy-batch] Wait 10 minutes, then re-run: ${rerunPlain()}`); process.exit(RATE_EXIT); }
  if (fails.length) process.exit(1);
}

main().catch((e) => { console.error(`[deploy-batch] fatal: ${e.message}`); process.exit(2); });
