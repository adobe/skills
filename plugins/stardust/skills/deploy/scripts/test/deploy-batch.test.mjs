#!/usr/bin/env node
// skills/deploy/scripts/test/deploy-batch.test.mjs — the deploy-batch.mjs contract against a local fake
// of its three hosts (one node http server on a random port standing in for the DA source API, the
// admin API and the delivered origin; no network): PUT → preview → live → .plain.html verify with the
// multipart field, the Authorization header and the ledger row; the already-live skip on re-run;
// --no-publish; the 401 policy (an expired JWT exits 3 before any request; a 401 burst on a valid token
// is retried on PUT, preview and live and the page lands; a 401 that persists through its retries on
// any page or step halts the batch with exit 3 — nothing new starts, pages in flight finish, the ledger
// is written, the halted page keeps its status and is never put-fail, one stderr HALT line with the
// exact re-run command — and the same command with a fresh token resumes); a 5xx that persists is a
// per-page FAIL with exit 1, not a halt, and so is a request that never gets an HTTP answer; the delivered
// origin answering 429 is retried, and a 429 that persists halts with exit 4, never a verify-fail; usage errors exit 2; --help; and that the token value never
// reaches stdout, stderr, a ledger or a log.
// Run: node <this file>.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'deploy-batch.mjs');
const proj = mkdtempSync(join(tmpdir(), 'deploy-batch-test-'));
const TOKEN = `tok-${randomBytes(12).toString('hex')}`;
const FRESH_TOKEN = `fresh-${randomBytes(12).toString('hex')}`; // the token after a refresh: the fake accepts it everywhere
// JWT-shaped tokens for the preflight: header.payload.signature, base64url, the payload carrying exp.
const jwt = (claims) => `${Buffer.from('{"alg":"RS256"}').toString('base64url')}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.${randomBytes(16).toString('base64url')}`;
const EXPIRED_EXP = Math.floor(Date.now() / 1000) - 2 * 3600;
const EXPIRED_JWT = jwt({ exp: EXPIRED_EXP, sub: 'x', client_id: 'test' });
const FUTURE_JWT = jwt({ exp: Math.floor(Date.now() / 1000) + 3600, sub: 'x' });
const SECRETS = [TOKEN, FRESH_TOKEN, EXPIRED_JWT, FUTURE_JWT];
const ORG = 'test-org'; const REPO = 'test-repo'; const BRANCH = 'main';
let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };
const allOutput = [];

// ---- fake DA source API + admin API + delivered origin -------------------------------------------------
const requests = [];
const count = { put: {}, preview: {}, live: {}, verify: {} };
const bump = (kind, p) => { count[kind][p] = (count[kind][p] || 0) + 1; return count[kind][p]; };
let throttled = false; // the delivered origin answers 429 to every .plain.html while set
const throttledPaths = new Set(); // … and to these paths' .plain.html while they are listed
const throttledOnce = new Set(); // … and once to these
const missingPaths = new Set(); // the delivered origin answers 404 to these paths' .plain.html while they are listed
const movedPaths = new Map(); // path → where the delivered origin redirects its .plain.html while it is listed
let liveFails = false; // POST /live/ answers 400 for a `-live-400` page while set
const putGates = new Map(); // path → a promise the PUT's answer waits for
const duringPut = new Map(); // path → an async function that runs before the PUT is answered
let hookError; // the first error a duringPut function threw: the PUT is answered all the same, and the run fails with it when its child exits
const putOk = new Set(); // pages whose fragment landed: the delivered origin answers 200 for these only
function parseMultipart(body, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType || ''); if (!m) return [];
  const delim = Buffer.from(`--${m[1] || m[2]}`);
  const parts = [];
  let idx = body.indexOf(delim);
  while (idx !== -1) {
    const start = idx + delim.length;
    if (body.subarray(start, start + 2).toString() === '--') break;
    const next = body.indexOf(delim, start);
    const chunk = body.subarray(start + 2, next - 2);
    const sep = chunk.indexOf('\r\n\r\n');
    parts.push({ headers: chunk.subarray(0, sep).toString('utf8'), data: chunk.subarray(sep + 4) });
    idx = next;
  }
  return parts;
}
const SRC = `/source/${ORG}/${REPO}`; const PREVIEW = `/preview/${ORG}/${REPO}/${BRANCH}`; const LIVE = `/live/${ORG}/${REPO}/${BRANCH}`;
// another repo of the org: the fake answers it as it answers REPO (the page path is what it keys on)
const OTHER = 'other-repo';
const asRepo = (url) => url.replace(`/${ORG}/${OTHER}/`, `/${ORG}/${REPO}/`);
const server = createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const url = asRepo(decodeURIComponent(req.url));
    const body = Buffer.concat(chunks);
    requests.push({ method: req.method, url: decodeURIComponent(req.url), headers: req.headers, body, parts: req.method === 'PUT' ? parseMultipart(body, req.headers['content-type']) : [] });
    const auth = req.headers.authorization;
    const valid = auth === `Bearer ${TOKEN}` || auth === `Bearer ${FRESH_TOKEN}`;
    const fresh = auth === `Bearer ${FRESH_TOKEN}`;
    const reply = (status, text = '', headers = {}) => { res.writeHead(status, headers); res.end(text); };
    if (req.method === 'PUT' && url.startsWith(`${SRC}/`) && url.endsWith('.html')) {
      const p = url.slice(SRC.length, -'.html'.length);
      const n = bump('put', p);
      if (/put-sever$/.test(p)) { req.socket.destroy(); return undefined; } // the connection drops: no HTTP status at all
      if (/-dead$/.test(p) && !fresh) return reply(401, ''); // the token is dead until refreshed
      if (/-dead-slow$/.test(p) && !fresh) { setTimeout(() => reply(401, ''), 400); return undefined; } // dead, and slow to say so
      if (/burst$/.test(p) && n <= 2) return reply(401, ''); // a valid token answered 401 under a burst, then accepted
      if (/flaky$/.test(p)) return reply(503, 'unavailable');
      if (/recover$/.test(p) && n <= 2) return reply(503, 'unavailable');
      if (!valid) return reply(401, 'bad token');
      const created = () => { putOk.add(p); reply(201, '{}', { 'content-type': 'application/json' }); };
      if (/slow$/.test(p)) { setTimeout(created, 800); return undefined; }
      if (putGates.has(p)) { putGates.get(p).then(created); return undefined; }
      if (duringPut.has(p)) { duringPut.get(p)().catch((e) => { hookError ??= e; }).then(created); return undefined; }
      return created();
    }
    if (req.method === 'POST' && url.startsWith(`${PREVIEW}/`)) {
      const p = url.slice(PREVIEW.length);
      const n = bump('preview', p);
      if (/prev-sever$/.test(p)) { req.socket.destroy(); return undefined; }
      if (/burst-prev$/.test(p) && n <= 2) return reply(401, '');
      if (!valid) return reply(401, 'bad token');
      return reply(200, '{}', { 'content-type': 'application/json' });
    }
    if (req.method === 'POST' && url.startsWith(`${LIVE}/`)) {
      const p = url.slice(LIVE.length);
      const n = bump('live', p);
      if (/live-sever$/.test(p)) { req.socket.destroy(); return undefined; }
      if (/-live-400$/.test(p) && liveFails) return reply(400, 'bad', { 'x-error': 'live refused' });
      if (/dead-live$/.test(p) && !fresh) return reply(401, '');
      if (/burst-live$/.test(p) && n <= 2) return reply(401, '');
      if (!valid) return reply(401, 'bad token');
      return reply(200, '{}', { 'content-type': 'application/json' });
    }
    if (req.method === 'GET' && url.endsWith('.plain.html')) {
      const p = url.slice(0, -'.plain.html'.length);
      const n = bump('verify', p);
      if (missingPaths.has(p)) return reply(404, 'not found');
      if (movedPaths.has(p)) return reply(302, '', { location: movedPaths.get(p) });
      if (throttled || throttledPaths.has(p) || throttledOnce.delete(p) || /-throttled$/.test(p) || (/throttle-once$/.test(p) && n === 1)) return reply(429, '', { 'x-error': 'Too Many Requests: 0 rps', 'retry-after': '0' });
      // an older version of a `-sever` page is still live: the delivered origin answers 200 for it
      return putOk.has(p) || /-sever$/.test(p) ? reply(200, '<div><p>delivered</p></div>', { 'content-type': 'text/html' }) : reply(404, 'not found');
    }
    return reply(405, `unexpected ${req.method} ${url}`);
  });
});
await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
const BASE = `http://127.0.0.1:${server.address().port}`;

// ---- fixtures + runner ---------------------------------------------------------------------------------
const FRAG = {};
const site = (dir, names) => {
  for (const n of names) {
    const f = join(proj, dir, `${n}.html`);
    mkdirSync(dirname(f), { recursive: true });
    FRAG[`/${n}`] = `<div><h1>${n}</h1><p>${randomBytes(6).toString('hex')}</p></div>\n`;
    writeFileSync(f, FRAG[`/${n}`]);
  }
};
const run = (args, { token = TOKEN, tokenEnv = 'DA_TOKEN', imsTokenFile, env: extra = {} } = {}) => new Promise((resolve, reject) => {
  const env = { ...process.env, DA_SOURCE_BASE: `${BASE}/source`, AEM_ADMIN_BASE: BASE, DEPLOY_VERIFY_ORIGIN: BASE, DEPLOY_EDS_BACKOFF_MS: '1', ...extra };
  delete env.DA_TOKEN; delete env.ADOBE_IMS_TOKEN_FILE; if (token) env[tokenEnv] = token;
  if (imsTokenFile) env.ADOBE_IMS_TOKEN_FILE = imsTokenFile;
  const p = spawn(process.execPath, [SCRIPT, '--org', ORG, '--repo', REPO, '--branch', BRANCH, '--backoff-ms', '1', ...args], { cwd: proj, env });
  let out = ''; let err = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
  p.on('close', (code) => { allOutput.push(out, err); const e = hookError; hookError = undefined; if (e) reject(e); else resolve({ code, out, err }); });
});
const ledgerOf = (dir) => JSON.parse(readFileSync(join(proj, dir, '.deploy-ledger.json'), 'utf8'));
const logOf = (dir) => readFileSync(join(proj, dir, '.deploy-log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const since = (from) => requests.slice(from);
const touching = (reqs, p) => reqs.filter((q) => q.url.includes(p));
const haltLines = (err) => err.split('\n').filter((l) => /^HALT /.test(l));
const rerunRe = (tokenEnv, tail) => new RegExp(`${tokenEnv}=<fresh token> node .*deploy-batch\\.mjs --org ${ORG} --repo ${REPO} --branch ${BRANCH} --backoff-ms 1 ${tail}$`, 'm');

// ---- (a) happy path ------------------------------------------------------------------------------------
await check('happy path: PUT (multipart `data`, text/html, Authorization) → preview → live → .plain.html verify, ledger `live`, log appended, exit 0', async () => {
  site('site-a', ['a1', 'nested/a2']);
  const from = requests.length;
  const r = await run(['--content', 'site-a', '--concurrency', '2']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(r.out, '', 'nothing on stdout');
  assert.match(r.err, /^\[deploy-batch\] 2 pages, 0 already live, 2 to drive \(concurrency 2, publish=true\)$/m);
  assert.match(r.err, /^\[\d\/2\] OK {3}\/a1 \(live\)$/m); assert.match(r.err, /^\[\d\/2\] OK {3}\/nested\/a2 \(live\)$/m);
  assert.match(r.err, /^\[deploy-batch\] done\. 2 ok, 0 failed\.$/m);
  assert.doesNotMatch(r.err, /FAIL|HALT/);
  const reqs = since(from);
  assert.deepEqual(reqs.map((q) => `${q.method} ${q.url}`).sort(), [
    `GET /a1.plain.html`, `GET /nested/a2.plain.html`,
    `POST ${LIVE}/a1`, `POST ${LIVE}/nested/a2`,
    `POST ${PREVIEW}/a1`, `POST ${PREVIEW}/nested/a2`,
    `PUT ${SRC}/a1.html`, `PUT ${SRC}/nested/a2.html`,
  ]);
  for (const q of reqs.filter((x) => x.method !== 'GET')) assert.equal(q.headers.authorization, `Bearer ${TOKEN}`);
  const put = reqs.find((q) => q.method === 'PUT' && q.url.endsWith('/nested/a2.html'));
  assert.match(put.headers['content-type'], /^multipart\/form-data; boundary=/);
  assert.equal(put.parts.length, 1);
  assert.match(put.parts[0].headers, /Content-Disposition: form-data; name="data"; filename="a2\.html"/i);
  assert.match(put.parts[0].headers, /Content-Type: text\/html/i);
  assert.equal(put.parts[0].data.toString('utf8'), FRAG['/nested/a2'], 'uploaded bytes equal the fragment file');
  // the order per page is PUT → preview → live → verify
  const a1 = reqs.filter((q) => /\/a1(\.html|\.plain\.html)?$/.test(q.url)).map((q) => q.method + (q.url.startsWith(LIVE) ? ' live' : q.url.startsWith(PREVIEW) ? ' preview' : ''));
  assert.deepEqual(a1, ['PUT', 'POST preview', 'POST live', 'GET']);
  const l = ledgerOf('site-a');
  assert.deepEqual(Object.keys(l).sort(), ['/a1', '/nested/a2']);
  assert.equal(l['/a1'].status, 'live'); assert.equal(l['/a1'].put, 201); assert.equal(l['/a1'].preview, 200); assert.equal(l['/a1'].live, 200); assert.equal(l['/a1'].verify, 'ok'); assert.equal(l['/a1'].attempts, 1);
  assert.ok(readFileSync(join(proj, 'site-a', '.deploy-ledger.json'), 'utf8').endsWith('}\n'), 'trailing newline');
  assert.deepEqual(readdirSync(join(proj, 'site-a')).filter((f) => f.startsWith('.')).sort(), ['.deploy-ledger.json', '.deploy-log.jsonl'], 'no tmp file, no lock dir left');
  const log = logOf('site-a');
  assert.equal(log.length, 2); assert.ok(log.every((e) => e.step === 'verify' && e.ok === true && e.t));
});
await check('re-run skips pages already live (re-verified on the delivered origin, no admin call); --force re-drives them', async () => {
  const from = requests.length;
  const r = await run(['--content', 'site-a']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.err, /^\[deploy-batch\] 2 pages, 2 already live, 0 to drive/m); assert.match(r.err, /done\. 0 ok, 0 failed\./);
  assert.deepEqual(since(from).map((q) => `${q.method} ${q.url}`).sort(), ['GET /a1.plain.html', 'GET /nested/a2.plain.html']);
  const from2 = requests.length;
  const r2 = await run(['--content', 'site-a', '--force']);
  assert.equal(r2.code, 0, r2.out + r2.err);
  assert.match(r2.err, /2 pages, 0 already live, 2 to drive/);
  assert.equal(since(from2).filter((q) => q.method === 'PUT').length, 2);
  assert.equal(ledgerOf('site-a')['/a1'].attempts, 1, '--force starts a fresh ledger');
});
await check('the publish guard: while <content>/.deploy-allow exists only the documents it lists are sent, --force or not; a --paths entry it does not list exits 2 with no request; without the file nothing changes', async () => {
  site('site-guard', ['new', 'visit/index', 'old', 'nav']);
  writeFileSync(join(proj, 'site-guard', '.deploy-allow'), '/new\n/visit/index\n');
  let from = requests.length;
  const r = await run(['--content', 'site-guard', '--force']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(requests.slice(from).filter((q) => q.method === 'PUT').map((q) => q.url).sort(), [`${SRC}/new.html`, `${SRC}/visit/index.html`], 'the actual PUT paths');
  assert.match(r.err, /\.deploy-allow: 2 document\(s\) it does not list are held — not sent/);
  writeFileSync(join(proj, 'site-guard.paths'), '/old\n/new\n');
  from = requests.length;
  const listed = await run(['--content', 'site-guard', '--paths', 'site-guard.paths', '--force']);
  assert.equal(listed.code, 2, listed.out + listed.err);
  assert.match(listed.err, /does not list \/old \(named in --paths\) — nothing was sent/);
  assert.equal(requests.length, from, 'no request at all');
  // a requested path whose file is absent (a ledger-only footer) is still a request for an older document
  writeFileSync(join(proj, 'site-guard.paths'), '/footer\n/new\n');
  from = requests.length;
  const absent = await run(['--content', 'site-guard', '--paths', 'site-guard.paths', '--force']);
  assert.equal(absent.code, 2, absent.out + absent.err);
  assert.match(absent.err, /does not list \/footer \(named in --paths\) — nothing was sent/);
  assert.equal(requests.length, from, 'no request at all, the allowed /new included');
  writeFileSync(join(proj, 'site-guard.paths'), '/old\n/new\n');
  writeFileSync(join(proj, 'site-guard', '.deploy-allow'), '');
  from = requests.length;
  assert.equal((await run(['--content', 'site-guard', '--force'])).code, 0);
  assert.equal(requests.length, from, 'an empty guard (a pass with no output yet) sends nothing');
  rmSync(join(proj, 'site-guard', '.deploy-allow'));
  from = requests.length;
  assert.equal((await run(['--content', 'site-guard', '--paths', 'site-guard.paths', '--force'])).code, 0);
  assert.deepEqual(requests.slice(from).filter((q) => q.method === 'PUT').map((q) => q.url).sort(), [`${SRC}/new.html`, `${SRC}/old.html`], 'no guard: --paths as before');
});

await check('the publish guard fails closed: the ledger beside --content shows an open extend pass and the guard file is missing — exit 2, no request; a closed pass, or no ledger, changes nothing', async () => {
  site('open-pass/content', ['old', 'new']);
  const ledger = join(proj, 'open-pass', 'stardust', 'status.jsonl');
  mkdirSync(dirname(ledger), { recursive: true });
  const line = (o) => `${JSON.stringify({ skill: 'stardust:replica', ...o })}\n`;
  writeFileSync(ledger, `${line({ phase: 'handoff', event: 'end' })}not json\n${line({ phase: 'extend', event: 'start', track: 'x1' })}${line({ phase: 'handoff', event: 'end', track: 'x1' })}`);
  let from = requests.length;
  const open = await run(['--content', 'open-pass/content', '--force']);
  assert.equal(open.code, 2, open.out + open.err);
  assert.match(open.err, /extend pass x1 is open .*and open-pass\/content\/\.deploy-allow is missing — nothing was sent or written/);
  assert.equal(requests.length, from, 'no request at all');
  writeFileSync(ledger, `${readFileSync(ledger, 'utf8')}${line({ phase: 'extend', event: 'end', track: 'x1' })}`);
  from = requests.length;
  assert.equal((await run(['--content', 'open-pass/content', '--force'])).code, 0);
  assert.equal(requests.slice(from).filter((q) => q.method === 'PUT').length, 2, 'the pass is closed: as on main');
});

await check('the publish guard is found from the project: with a pass open, --content naming a sub-directory of content/, or a copy below the project, exits 2 with no request; --content content still sends the guard\'s documents', async () => {
  site('sub-pass/content', ['old', 'new']); site('sub-pass/content/en', ['about']); site('sub-pass/copy/content', ['old']);
  const line = (o) => `${JSON.stringify({ skill: 'stardust:replica', phase: 'extend', ...o })}\n`;
  mkdirSync(join(proj, 'sub-pass', 'stardust'), { recursive: true });
  writeFileSync(join(proj, 'sub-pass', 'stardust', 'status.jsonl'), line({ event: 'start', track: 'x1' }));
  writeFileSync(join(proj, 'sub-pass', 'content', '.deploy-allow'), '# pass x1\n/new\n');
  for (const dir of ['sub-pass/content/en', 'sub-pass/copy/content', 'sub-pass']) {
    const from = requests.length;
    const r = await run(['--content', dir, '--force']);
    assert.equal(r.code, 2, `${dir}: ${r.out}${r.err}`);
    assert.match(r.err, /extend pass x1 is open .* is not a directory directly under that project .*nothing was sent or written/, dir);
    assert.equal(requests.length, from, `${dir}: no request at all`);
  }
  // the content directory itself — by its path, through a link from outside the project, or as a link the project
  // holds to a tree kept elsewhere: the guard applies
  symlinkSync(join(proj, 'sub-pass', 'content'), join(proj, 'sub-link'));
  site('kept-elsewhere', ['aged', 'fresh']);   // no ledger at or above it: the project is found from the link's own path
  writeFileSync(join(proj, 'kept-elsewhere', '.deploy-allow'), '# pass x1\n/fresh\n');
  mkdirSync(join(proj, 'lnk-pass', 'stardust'), { recursive: true });
  writeFileSync(join(proj, 'lnk-pass', 'stardust', 'status.jsonl'), line({ event: 'start', track: 'x1' }));
  symlinkSync(join(proj, 'kept-elsewhere'), join(proj, 'lnk-pass', 'content'));
  for (const [dir, sent] of [['sub-pass/content', 'new'], ['sub-link', 'new'], ['lnk-pass/content', 'fresh']]) {
    const from = requests.length;
    const r = await run(['--content', dir, '--force']);
    assert.equal(r.code, 0, `${dir}: ${r.err}`);
    assert.deepEqual(requests.slice(from).filter((q) => q.method === 'PUT').map((q) => q.url), [`${SRC}/${sent}.html`], dir);
  }
});

await check('--no-publish: PUT → preview → verify only, ledger `previewed`, no POST /live', async () => {
  site('site-np', ['np1']);
  const from = requests.length;
  const r = await run(['--content', 'site-np', '--no-publish']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.err, /^\[1\/1\] OK {3}\/np1 \(previewed\)$/m);
  assert.deepEqual(since(from).map((q) => `${q.method} ${q.url}`), [`PUT ${SRC}/np1.html`, `POST ${PREVIEW}/np1`, 'GET /np1.plain.html']);
  assert.equal(ledgerOf('site-np')['/np1'].status, 'previewed'); assert.equal(ledgerOf('site-np')['/np1'].live, undefined);
});

// ---- (b) a 401 burst on a valid token ------------------------------------------------------------------
await check('a 401 burst on a valid token (401, 401, then accepted) is retried like a 429 on PUT, preview and live — every page lands, no HALT, exit 0', async () => {
  site('site-b', ['burst', 'burst-prev', 'burst-live', 'plain']);
  const from = requests.length;
  const r = await run(['--content', 'site-b', '--concurrency', '4', '--retries', '3']);
  assert.equal(r.code, 0, r.out + r.err);
  for (const p of ['burst', 'burst-prev', 'burst-live', 'plain']) assert.match(r.err, new RegExp(`^\\[\\d/4\\] OK {3}/${p} \\(live\\)$`, 'm'));
  assert.match(r.err, /done\. 4 ok, 0 failed\./); assert.doesNotMatch(r.err, /HALT|FAIL|401/);
  const reqs = since(from);
  assert.equal(reqs.filter((q) => q.method === 'PUT' && q.url.endsWith('/burst.html')).length, 3, 'PUT: 401, 401, 201');
  assert.equal(reqs.filter((q) => q.method === 'POST' && q.url === `${PREVIEW}/burst-prev`).length, 3, 'preview: 401, 401, 200');
  assert.equal(reqs.filter((q) => q.method === 'POST' && q.url === `${LIVE}/burst-live`).length, 3, 'live: 401, 401, 200');
  assert.equal(reqs.filter((q) => q.method === 'PUT' && q.url.endsWith('/plain.html')).length, 1);
  const l = ledgerOf('site-b');
  for (const p of ['/burst', '/burst-prev', '/burst-live', '/plain']) { assert.equal(l[p].status, 'live'); assert.equal(l[p].put, 201); assert.equal(l[p].preview, 200); assert.equal(l[p].live, 200); }
});

// ---- (c) a persistent 401 halts -------------------------------------------------------------------------
await check('a 401 that persists through its retries on page 2 of 4 halts: exit 3, one HALT line with the re-run command, page 1 live, page 2 not failed, pages 3–4 not attempted, ledger written', async () => {
  site('site-c', ['c1', 'c2-dead', 'c3', 'c4']);
  const from = requests.length;
  const r = await run(['--content', 'site-c', '--concurrency', '1', '--retries', '2']);
  assert.equal(r.code, 3, r.out + r.err);
  assert.equal(r.out, '', 'nothing on stdout');
  assert.match(r.err, /^\[1\/4\] OK {3}\/c1 \(live\)$/m);
  assert.match(r.err, /^\[2\/4\] HALT \/c2-dead \(put 401 after 3 attempts — status kept pending, not failed\)$/m);
  assert.match(r.err, /^\[deploy-batch\] halted on a 401\. 1 ok, 0 failed, 3 left for the re-run \(the halted page and the pages not started keep their status; the ledger resumes them\)\.$/m);
  assert.doesNotMatch(r.err, /FAIL|put-fail/);
  const halts = haltLines(r.err);
  assert.equal(halts.length, 1, `one HALT line: ${r.err}`);
  assert.match(halts[0], /^HALT \/c2-dead 401 after 3 attempts — refresh DA_TOKEN and re-run: /);
  assert.match(halts[0], rerunRe('DA_TOKEN', '--content site-c --concurrency 1 --retries 2'));
  const reqs = since(from);
  assert.equal(touching(reqs, '/c2-dead').length, 3, 'three PUT attempts on the halted page, nothing else for it');
  assert.ok(reqs.filter((q) => q.url.includes('/c2-dead')).every((q) => q.method === 'PUT'));
  assert.equal(touching(reqs, '/c3').length + touching(reqs, '/c4').length, 0, 'pages 3–4 were never attempted');
  const l = ledgerOf('site-c');
  assert.equal(l['/c1'].status, 'live');
  assert.deepEqual(Object.keys(l['/c2-dead']).sort(), ['attempts', 'status', 'ts']);
  assert.equal(l['/c2-dead'].status, 'pending', 'never put-fail because of a 401'); assert.equal(l['/c2-dead'].attempts, 1);
  assert.equal(l['/c3'], undefined); assert.equal(l['/c4'], undefined);
  assert.ok(readFileSync(join(proj, 'site-c', '.deploy-ledger.json'), 'utf8').endsWith('}\n'));
  assert.deepEqual(readdirSync(join(proj, 'site-c')).filter((f) => f.startsWith('.')).sort(), ['.deploy-ledger.json', '.deploy-log.jsonl'], 'no tmp file, no lock dir after the halt checkpoint');
  const halt = logOf('site-c').find((e) => e.path === '/c2-dead');
  assert.deepEqual({ step: halt.step, status: halt.status, attempts: halt.attempts, halt: halt.halt }, { step: 'put', status: 401, attempts: 3, halt: true });
  // the same command with a fresh token resumes: c1 skipped (already live), c2-dead / c3 / c4 delivered
  const from2 = requests.length;
  const r2 = await run(['--content', 'site-c', '--concurrency', '1', '--retries', '2'], { token: FRESH_TOKEN });
  assert.equal(r2.code, 0, r2.out + r2.err);
  assert.match(r2.err, /4 pages, 1 already live, 3 to drive/); assert.match(r2.err, /done\. 3 ok, 0 failed\./);
  assert.equal(since(from2).filter((q) => q.method === 'PUT').length, 3);
  const l2 = ledgerOf('site-c');
  for (const p of ['/c1', '/c2-dead', '/c3', '/c4']) assert.equal(l2[p].status, 'live');
  assert.equal(l2['/c2-dead'].attempts, 2, 'the halted page carries its attempt count into the resume');
});
await check('at the halt nothing new starts while the page already in flight finishes (ledger `live`); a persistent 401 on the live step halts too, status kept', async () => {
  site('site-c2', ['a-slow', 'b-dead', 'c3', 'c4']);
  const from = requests.length;
  const r = await run(['--content', 'site-c2', '--concurrency', '2', '--retries', '2']);
  assert.equal(r.code, 3, r.out + r.err);
  assert.match(r.err, /^\[\d\/4\] HALT \/b-dead \(put 401 after 3 attempts — status kept pending, not failed\)$/m);
  assert.match(r.err, /^\[\d\/4\] OK {3}\/a-slow \(live\)$/m);
  assert.match(r.err, /halted on a 401\. 1 ok, 0 failed, 3 left for the re-run/);
  assert.equal(haltLines(r.err).length, 1);
  assert.match(haltLines(r.err)[0], rerunRe('DA_TOKEN', '--content site-c2 --concurrency 2 --retries 2'));
  const reqs = since(from);
  assert.equal(touching(reqs, '/c3').length + touching(reqs, '/c4').length, 0, 'the queued pages were never started');
  assert.deepEqual(touching(reqs, '/a-slow').map((q) => q.method), ['PUT', 'POST', 'POST', 'GET'], 'the in-flight page ran its whole chain');
  const l = ledgerOf('site-c2');
  assert.equal(l['/a-slow'].status, 'live'); assert.equal(l['/b-dead'].status, 'pending'); assert.equal(l['/c3'], undefined);
  // a 401 that persists on POST /live/ (after PUT and preview were accepted) is the same halt
  site('site-c3', ['dead-live']);
  const from2 = requests.length;
  const r2 = await run(['--content', 'site-c3', '--retries', '1']);
  assert.equal(r2.code, 3, r2.out + r2.err);
  assert.match(r2.err, /^\[1\/1\] HALT \/dead-live \(live 401 after 2 attempts — status kept pending, not failed\)$/m);
  assert.equal(haltLines(r2.err).length, 1); assert.match(haltLines(r2.err)[0], /^HALT \/dead-live 401 after 2 attempts — refresh DA_TOKEN and re-run: /);
  assert.deepEqual(since(from2).map((q) => `${q.method} ${q.url}`), [`PUT ${SRC}/dead-live.html`, `POST ${PREVIEW}/dead-live`, `POST ${LIVE}/dead-live`, `POST ${LIVE}/dead-live`]);
  const rec = ledgerOf('site-c3')['/dead-live'];
  assert.equal(rec.status, 'pending'); assert.equal(rec.put, 201); assert.equal(rec.preview, 200); assert.equal(rec.live, undefined); assert.equal(rec.lastError, undefined);
});

// ---- (d) expired JWT ------------------------------------------------------------------------------------
await check('an expired JWT exits 3 before any request (the fake sees none, no ledger is written), naming the expiry and the re-run command; --token-env names that variable; a future-exp JWT is tried', async () => {
  site('site-d', ['d1', 'd2']);
  const from = requests.length;
  const r = await run(['--content', 'site-d'], { token: EXPIRED_JWT });
  assert.equal(r.code, 3, r.out + r.err);
  assert.equal(r.out, '');
  assert.equal(r.err.trim().split('\n').length, 1, r.err);
  assert.match(r.err, new RegExp(`^\\[deploy-batch\\] DA_TOKEN is expired — its exp claim is ${new Date(EXPIRED_EXP * 1000).toISOString().replace(/[.]/g, '\\.')} \\(\\d+ min ago\\); nothing was sent\\. Refresh it and re-run: `));
  assert.match(r.err, rerunRe('DA_TOKEN', '--content site-d'));
  assert.equal(requests.length, from, 'no request left the process');
  assert.ok(!existsSync(join(proj, 'site-d', '.deploy-ledger.json')) && !existsSync(join(proj, 'site-d', '.deploy-log.jsonl')), 'nothing written');
  const r2 = await run(['--content', 'site-d', '--token-env', 'MY_TOKEN'], { token: EXPIRED_JWT, tokenEnv: 'MY_TOKEN' });
  assert.equal(r2.code, 3, r2.out + r2.err);
  assert.match(r2.err, /^\[deploy-batch\] MY_TOKEN is expired — /); assert.match(r2.err, rerunRe('MY_TOKEN', '--content site-d --token-env MY_TOKEN'));
  assert.equal(requests.length, from);
  // a JWT with a future exp reaches the admin API; the fake does not know it, so its 401 persists and the batch halts on the first page
  const r3 = await run(['--content', 'site-d', '--concurrency', '1', '--retries', '1'], { token: FUTURE_JWT });
  assert.equal(r3.code, 3, r3.out + r3.err);
  assert.doesNotMatch(r3.err, /is expired/);
  assert.match(r3.err, /^\[1\/2\] HALT \/d1 \(put 401 after 2 attempts/m);
  assert.equal(since(from).length, 2, 'two PUT attempts on the first page, then the halt');
  assert.equal(ledgerOf('site-d')['/d1'].status, 'pending'); assert.equal(ledgerOf('site-d')['/d2'], undefined);
});

// ---- (e) a persistent 5xx is a per-page failure, not a halt ---------------------------------------------
await check('a 5xx that persists through --retries is a per-page FAIL (put-fail, exit 1) and the batch runs on; the re-run re-drives only the failures and a 5xx that clears lands', async () => {
  site('site-e', ['e1', 'e3', 'flaky', 'recover']);
  const from = requests.length;
  const r = await run(['--content', 'site-e', '--concurrency', '1', '--retries', '1']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.err, /^\[1\/4\] OK {3}\/e1 \(live\)$/m); assert.match(r.err, /^\[2\/4\] OK {3}\/e3 \(live\)$/m);
  assert.match(r.err, /^\[3\/4\] FAIL \/flaky \(put-fail\)$/m); assert.match(r.err, /^\[4\/4\] FAIL \/recover \(put-fail\)$/m);
  assert.match(r.err, /^\[deploy-batch\] done\. 2 ok, 2 failed\.$/m);
  assert.match(r.err, /^FAILS \(re-run the same command to re-drive — succeeded pages are skipped\):$/m);
  assert.match(r.err, /^ {2}\/flaky {2}put-fail {2}PUT 503 unavailable$/m);
  assert.doesNotMatch(r.err, /HALT|halted|401/);
  assert.equal(touching(since(from), '/flaky').length, 2, '1 + 1 retry');
  const l = ledgerOf('site-e');
  assert.equal(l['/flaky'].status, 'put-fail'); assert.equal(l['/flaky'].put, 503); assert.equal(l['/flaky'].lastError, 'PUT 503 unavailable'); assert.equal(l['/flaky'].attempts, 1);
  assert.equal(l['/e1'].status, 'live');
  const fail = logOf('site-e').find((e) => e.path === '/flaky');
  assert.deepEqual({ step: fail.step, status: fail.status, attempts: fail.attempts, halt: fail.halt }, { step: 'put', status: 503, attempts: 2, halt: undefined });
  // re-run with more retries: e1/e3 skipped (already live), recover clears on its third attempt, flaky still fails
  count.put = {};
  const from2 = requests.length;
  const r2 = await run(['--content', 'site-e', '--concurrency', '1', '--retries', '4']);
  assert.equal(r2.code, 1, r2.out + r2.err);
  assert.match(r2.err, /4 pages, 2 already live, 2 to drive/);
  assert.match(r2.err, /^\[\d\/2\] OK {3}\/recover \(live\)$/m); assert.match(r2.err, /^\[\d\/2\] FAIL \/flaky \(put-fail\)$/m);
  assert.match(r2.err, /done\. 1 ok, 1 failed\./);
  assert.equal(touching(since(from2), '/recover').filter((q) => q.method === 'PUT').length, 3, '503, 503, 201');
  assert.equal(touching(since(from2), '/flaky').length, 5, '1 + 4 retries');
  const l2 = ledgerOf('site-e');
  assert.equal(l2['/recover'].status, 'live'); assert.equal(l2['/recover'].attempts, 2); assert.equal(l2['/flaky'].status, 'put-fail'); assert.equal(l2['/flaky'].attempts, 2);
});

await check('a transport failure that persists through --retries (no HTTP status) fails the page at that step — put-fail, preview-fail or live-fail, exit 1, no later step — even when an older version is still served', async () => {
  site('site-sever', ['ok', 'put-sever', 'prev-sever', 'live-sever']);
  const from = requests.length;
  const r = await run(['--content', 'site-sever', '--concurrency', '1', '--retries', '1']);
  assert.equal(r.code, 1, r.out + r.err);
  const l = ledgerOf('site-sever');
  assert.equal(l['/ok'].status, 'live');
  assert.equal(l['/put-sever'].status, 'put-fail'); assert.equal(l['/prev-sever'].status, 'preview-fail'); assert.equal(l['/live-sever'].status, 'live-fail');
  for (const p of ['/put-sever', '/prev-sever', '/live-sever']) assert.match(l[p].lastError, /^(PUT|preview|live) 0 /, `${p}: ${l[p].lastError}`);
  const seen = (method, prefix, p) => requests.slice(from).filter((q) => q.method === method && q.url === `${prefix}${p}`).length;
  assert.equal(seen('POST', PREVIEW, '/put-sever'), 0, 'a PUT that never landed is not previewed');
  assert.equal(seen('POST', LIVE, '/prev-sever'), 0, 'a preview that never landed is not published');
  assert.equal(seen('GET', '', '/live-sever.plain.html'), 0, 'a publish that never landed is not verified');
  assert.match(r.err, /^\[\d\/4\] FAIL \/put-sever \(put-fail\)$/m);
});

// ---- usage, --help --------------------------------------------------------------------------------------
await check('usage errors exit 2 (unknown flag, missing --org/--repo/--branch, no token) with nothing sent; --help prints the header, exits 0, writes nothing', async () => {
  const from = requests.length;
  const bad = async (args, re, opts) => { const r = await run(args, opts); assert.equal(r.code, 2, `${args.join(' ')}: ${r.out}${r.err}`); assert.match(r.err, re); };
  await bad(['--content', 'site-a', '--bogus'], /^\[deploy-batch\] fatal: unknown arg: --bogus$/m);
  await bad(['--content', 'site-a'], /fatal: missing token in env DA_TOKEN/, { token: null });
  await bad(['--content', 'site-a', '--token-env', 'OTHER'], /fatal: missing token in env OTHER/);
  const p = spawn(process.execPath, [SCRIPT, '--repo', REPO, '--branch', BRANCH], { cwd: proj, env: { ...process.env, DA_TOKEN: TOKEN } });
  const noOrg = await new Promise((resolve) => { let err = ''; p.stderr.on('data', (d) => { err += d; }); p.on('close', (code) => resolve({ code, err })); });
  assert.equal(noOrg.code, 2); assert.match(noOrg.err, /--org, --repo and --branch are required/); allOutput.push(noOrg.err);
  assert.equal(requests.length, from, 'no request left the process');
  const scratch = mkdtempSync(join(tmpdir(), 'deploy-batch-help-'));
  const h = spawn(process.execPath, [SCRIPT, '--help'], { cwd: scratch, env: { ...process.env, DA_TOKEN: '' } });
  const help = await new Promise((resolve) => { let out = ''; h.stdout.on('data', (d) => { out += d; }); h.on('close', (code) => resolve({ code, out })); });
  assert.equal(help.code, 0); assert.match(help.out, /^deploy-batch\.mjs — resumable, concurrent PUT → preview → live driver for DA\./);
  assert.match(help.out, /Exit codes: 0 every page live/); assert.match(help.out, /3 token halt/); assert.match(help.out, /DA_SOURCE_BASE/); assert.match(help.out, /--backoff-ms/);
  assert.deepEqual(readdirSync(scratch), [], '--help wrote nothing'); rmSync(scratch, { recursive: true, force: true });
});

// ---- (g) --token-file <path> ----------------------------------------------------------------------------
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
await check('--token-file <path> reads the token from the file once at start (trailing newline ignored; DA_TOKEN unset); the expiry and HALT lines name the file and the re-run command carries no <var>= prefix; the same command resumes once the file is fresh', async () => {
  const tokenFile = join(proj, 'da-token'); writeFileSync(tokenFile, `${TOKEN}\n`);
  site('site-f', ['f1']);
  const from = requests.length;
  const r = await run(['--content', 'site-f', '--token-file', tokenFile], { token: null });
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.err, /^\[1\/1\] OK {3}\/f1 \(live\)$/m);
  const admin = since(from).filter((q) => q.method !== 'GET');
  assert.equal(admin.length, 3, 'PUT, preview, live');
  for (const q of admin) assert.equal(q.headers.authorization, `Bearer ${TOKEN}`, 'the file value without its newline');
  assert.equal(ledgerOf('site-f')['/f1'].status, 'live');
  // a 401 that persists: the HALT line names the file and says how to refresh it; no `<var>=<fresh token>` prefix
  site('site-f2', ['g-dead']);
  const h = await run(['--content', 'site-f2', '--retries', '1', '--token-file', tokenFile], { token: null });
  assert.equal(h.code, 3, h.out + h.err);
  assert.match(h.err, /^\[1\/1\] HALT \/g-dead \(put 401 after 2 attempts — status kept pending, not failed\)$/m);
  const halts = haltLines(h.err);
  assert.equal(halts.length, 1, `one HALT line: ${h.err}`);
  assert.match(halts[0], new RegExp(`^HALT /g-dead 401 after 2 attempts — write a fresh token to ${esc(tokenFile)} and re-run: node \\S+deploy-batch\\.mjs --org ${ORG} --repo ${REPO} --branch ${BRANCH} --backoff-ms 1 --content site-f2 --retries 1 --token-file ${esc(tokenFile)}   \\(after writing the fresh token to ${esc(tokenFile)}\\)$`));
  assert.doesNotMatch(h.err, /<fresh token>|DA_TOKEN/);
  assert.equal(ledgerOf('site-f2')['/g-dead'].status, 'pending', 'never put-fail because of a 401');
  // an expired JWT in the file: exit 3 before any request, the line names the file
  writeFileSync(tokenFile, `${EXPIRED_JWT}\n`);
  const from2 = requests.length;
  const x = await run(['--content', 'site-f2', '--token-file', tokenFile], { token: null });
  assert.equal(x.code, 3, x.out + x.err);
  assert.equal(x.err.trim().split('\n').length, 1, x.err);
  assert.match(x.err, new RegExp(`^\\[deploy-batch\\] the token in ${esc(tokenFile)} is expired — its exp claim is ${new Date(EXPIRED_EXP * 1000).toISOString().replace(/[.]/g, '\\.')} \\(\\d+ min ago\\); nothing was sent\\. Refresh it and re-run: node \\S+deploy-batch\\.mjs .* --content site-f2 --token-file ${esc(tokenFile)}   \\(after writing the fresh token to ${esc(tokenFile)}\\)$`, 'm'));
  assert.doesNotMatch(x.err, /<fresh token>|DA_TOKEN/);
  assert.equal(requests.length, from2, 'no request left the process');
  // the same command resumes once the file holds a fresh token
  writeFileSync(tokenFile, FRESH_TOKEN);
  const r2 = await run(['--content', 'site-f2', '--retries', '1', '--token-file', tokenFile], { token: null });
  assert.equal(r2.code, 0, r2.out + r2.err);
  assert.match(r2.err, /done\. 1 ok, 0 failed\./);
  assert.equal(ledgerOf('site-f2')['/g-dead'].status, 'live'); assert.equal(ledgerOf('site-f2')['/g-dead'].attempts, 2);
});
await check('no flag and DA_TOKEN unset: the file named by ADOBE_IMS_TOKEN_FILE is the --token-file (HALT names it); DA_TOKEN set wins; --token-env never falls back', async () => {
  const imsFile = join(proj, 'ims-token'); writeFileSync(imsFile, `${TOKEN}\n`);
  site('site-ims', ['i1']);
  const from = requests.length;
  const r = await run(['--content', 'site-ims'], { token: null, imsTokenFile: imsFile });
  assert.equal(r.code, 0, r.out + r.err);
  for (const q of since(from).filter((x) => x.method !== 'GET')) assert.equal(q.headers.authorization, `Bearer ${TOKEN}`);
  site('site-ims2', ['j-dead']);
  const h = await run(['--content', 'site-ims2', '--retries', '1'], { token: null, imsTokenFile: imsFile });
  assert.equal(h.code, 3, h.out + h.err);
  assert.match(haltLines(h.err)[0], new RegExp(`write a fresh token to ${esc(imsFile)} and re-run: node `));
  writeFileSync(imsFile, 'not-the-token');
  site('site-ims3', ['k1']);
  const w = await run(['--content', 'site-ims3'], { token: TOKEN, imsTokenFile: imsFile });
  assert.equal(w.code, 0, 'DA_TOKEN wins over the file');
  const e = await run(['--content', 'site-ims3', '--token-env', 'OTHER'], { token: null, imsTokenFile: imsFile });
  assert.equal(e.code, 2); assert.match(e.err, /fatal: missing token in env OTHER/);
});
await check('--token-file usage errors exit 2 with nothing sent: together with --token-env, a missing file (named), an empty file (named) — DA_TOKEN in the environment does not stand in; --help names the flag', async () => {
  const from = requests.length;
  const tokenFile = join(proj, 'da-token'); writeFileSync(tokenFile, TOKEN);
  const both = await run(['--content', 'site-f', '--token-file', tokenFile, '--token-env', 'X'], { token: null });
  assert.equal(both.code, 2, both.out + both.err); assert.match(both.err, /^\[deploy-batch\] fatal: give at most one of --token-env \/ --token-file$/m);
  const missing = join(proj, 'no-such-token');
  const miss = await run(['--content', 'site-f', '--token-file', missing], { token: TOKEN });
  assert.equal(miss.code, 2, miss.out + miss.err); assert.match(miss.err, new RegExp(`^\\[deploy-batch\\] fatal: cannot read --token-file ${esc(missing)}: `, 'm'));
  writeFileSync(tokenFile, '  \n');
  const empty = await run(['--content', 'site-f', '--token-file', tokenFile], { token: TOKEN });
  assert.equal(empty.code, 2, empty.out + empty.err); assert.match(empty.err, new RegExp(`^\\[deploy-batch\\] fatal: --token-file ${esc(tokenFile)} is empty$`, 'm'));
  assert.equal(requests.length, from, 'no request left the process');
  const help = await run(['--help']); assert.equal(help.code, 0); assert.match(help.out, /--token-env DA_TOKEN \| --token-file <path>/); assert.match(help.out, /--token-file read the token from this file instead/);
});

// ---- (f) the token never leaks ---------------------------------------------------------------------------
// ---- (f) the delivered origin answers 429 -----------------------------------------------------------------
await check('a 429 once on the delivered check is retried and the page lands (exit 0)', async () => {
  site('site-t', ['t1', 'throttle-once']);
  const r = await run(['--content', 'site-t', '--concurrency', '1']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(count.verify['/throttle-once'], 2);
  assert.equal(ledgerOf('site-t')['/throttle-once'].status, 'live');
});
await check('a 429 that persists on the delivered check halts: exit 4, one HALT line with the re-run command and no token, the page keeps its status (never verify-fail), the pages after it are not attempted', async () => {
  site('site-u', ['u1', 'u2-throttled', 'u3']);
  const from = requests.length;
  const r = await run(['--content', 'site-u', '--concurrency', '1']);
  assert.equal(r.code, 4, r.out + r.err);
  assert.match(r.err, /^\[1\/3\] OK {3}\/u1 \(live\)$/m);
  assert.match(r.err, /^\[2\/3\] HALT \/u2-throttled \(verify 429: the delivery host is rate-limiting — status kept pending, not failed\)$/m);
  assert.doesNotMatch(r.err, /FAIL|verify-fail/);
  const halts = haltLines(r.err);
  assert.equal(halts.length, 1, r.err);
  assert.match(halts[0], /^HALT \/u2-throttled 429 — the delivery host answered 429 through every retry; nothing is wrong with the page\. Wait 10 minutes, then re-run: node .*deploy-batch\.mjs .*--content site-u --concurrency 1$/);
  assert.doesNotMatch(halts[0], /fresh token/);
  assert.equal(touching(since(from), '/u3').length, 0, 'the page after the halt was never attempted');
  const l = ledgerOf('site-u');
  assert.equal(l['/u1'].status, 'live'); assert.equal(l['/u2-throttled'].status, 'pending'); assert.equal(l['/u3'], undefined);
});
await check('the re-run printed after a 429 halt checks the halted page again and never re-sends it: no PUT, preview or live for it (#1016 F1)', async () => {
  site('site-r', ['r1', 'r2-held', 'r3']);
  throttledPaths.add('/r2-held');
  const r = await run(['--content', 'site-r', '--concurrency', '1']);
  throttledPaths.delete('/r2-held');
  assert.equal(r.code, 4, r.out + r.err);
  assert.equal(ledgerOf('site-r')['/r2-held'].status, 'pending');
  const from = requests.length;
  const r2 = await run(['--content', 'site-r', '--concurrency', '1']); // the command the HALT line printed
  assert.equal(r2.code, 0, r2.out + r2.err);
  const held = touching(since(from), '/r2-held').map((q) => `${q.method} ${q.url}`);
  assert.deepEqual(held, ['GET /r2-held.plain.html'], 'only the delivered check');
  assert.deepEqual(touching(since(from), '/r3').filter((q) => q.method === 'PUT').length, 1, 'the page never started is sent');
  const l = ledgerOf('site-r');
  assert.equal(l['/r2-held'].status, 'live'); assert.equal(l['/r2-held'].verify, 'ok'); assert.equal(l['/r2-held'].verifyPending, undefined);
  assert.match(r2.err, /3 pages, 1 already live, 1 checked after a 429 halt, 1 to drive/);
});
await check('after a 429 halt, a page whose file changed is sent again on the re-run (its check stood for the old content)', async () => {
  site('site-s', ['s1-held']);
  throttledPaths.add('/s1-held');
  assert.equal((await run(['--content', 'site-s', '--concurrency', '1'])).code, 4);
  throttledPaths.delete('/s1-held');
  writeFileSync(join(proj, 'site-s', 's1-held.html'), '<div><h1>s1</h1><p>edited</p></div>\n');
  const from = requests.length;
  const r = await run(['--content', 'site-s', '--concurrency', '1']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(since(from).map((q) => q.method), ['PUT', 'POST', 'POST', 'GET']);
});
await check('the forced command printed after a 429 halt checks the halted page again and never re-sends it (#1016 round 2)', async () => {
  site('site-f', ['f1', 'f2-held']);
  throttledPaths.add('/f2-held');
  const r = await run(['--content', 'site-f', '--concurrency', '1', '--force']);
  throttledPaths.delete('/f2-held');
  assert.equal(r.code, 4, r.out + r.err);
  assert.match(haltLines(r.err)[0], /--force$/, 'the printed command is the forced one');
  const from = requests.length;
  const r2 = await run(['--content', 'site-f', '--concurrency', '1', '--force']);
  assert.equal(r2.code, 0, r2.out + r2.err);
  assert.deepEqual(touching(since(from), '/f2-held').map((q) => `${q.method} ${q.url}`), ['GET /f2-held.plain.html']);
  assert.equal(touching(since(from), '/f1').filter((q) => q.method === 'PUT').length, 1, '--force still re-sends the other pages');
  assert.equal(ledgerOf('site-f')['/f2-held'].status, 'live');
});
await check('after a 429 halt, a re-run to another repo sends the page, even when that repo serves the path (#1016 round 2)', async () => {
  site('site-g', ['g1-held']);
  throttledPaths.add('/g1-held');
  assert.equal((await run(['--content', 'site-g', '--concurrency', '1'])).code, 4);
  throttledPaths.delete('/g1-held');
  const from = requests.length;
  const r = await run(['--content', 'site-g', '--concurrency', '1', '--repo', OTHER]);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(since(from).map((q) => `${q.method} ${q.url}`), [
    `PUT /source/${ORG}/${OTHER}/g1-held.html`, `POST /preview/${ORG}/${OTHER}/${BRANCH}/g1-held`, `POST /live/${ORG}/${OTHER}/${BRANCH}/g1-held`, 'GET /g1-held.plain.html',
  ], 'the page is sent to the other repo, and lands');
  assert.equal(ledgerOf('site-g')['/g1-held'].status, 'live');
  assert.equal(ledgerOf('site-g')['/g1-held'].verifyPending, undefined);
});
await check('a page whose row reads live but carries a verifyPending for older bytes is sent again, never skipped as live (#1016 round 2)', async () => {
  site('site-h', ['h1']);
  assert.equal((await run(['--content', 'site-h', '--concurrency', '1'])).code, 0);
  // the state a 429 halt leaves on a page the ledger read live: status kept, verifyPending for the bytes then sent
  const l = ledgerOf('site-h');
  l['/h1'].verifyPending = { sha: 'older', org: ORG, repo: REPO, branch: BRANCH, tld: 'aem.live' };
  writeFileSync(join(proj, 'site-h', '.deploy-ledger.json'), `${JSON.stringify(l, null, 2)}\n`);
  const from = requests.length;
  const r = await run(['--content', 'site-h', '--concurrency', '1']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(since(from).map((q) => q.method), ['PUT', 'POST', 'POST', 'GET']);
  assert.equal(ledgerOf('site-h')['/h1'].verifyPending, undefined);
});
await check('a page sent again after a stale verifyPending loses it at once: a failed live step never leaves it to vouch for older bytes (#1016 round 3)', async () => {
  site('site-k', ['k1-live-400']);
  const A = readFileSync(join(proj, 'site-k', 'k1-live-400.html'), 'utf8');
  throttledPaths.add('/k1-live-400');
  assert.equal((await run(['--content', 'site-k', '--concurrency', '1'])).code, 4, 'A is sent, then the check gets 429s');
  throttledPaths.delete('/k1-live-400');
  writeFileSync(join(proj, 'site-k', 'k1-live-400.html'), '<div><h1>k1</h1><p>B</p></div>\n');
  liveFails = true;
  const b = await run(['--content', 'site-k', '--concurrency', '1']);
  liveFails = false;
  assert.equal(b.code, 1, 'B fails at its live step');
  assert.equal(ledgerOf('site-k')['/k1-live-400'].verifyPending, undefined, 'the record for A is gone');
  writeFileSync(join(proj, 'site-k', 'k1-live-400.html'), A);
  const from = requests.length;
  const r = await run(['--content', 'site-k', '--concurrency', '1', '--force']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(since(from).map((q) => q.method), ['PUT', 'POST', 'POST', 'GET'], 'A is sent again, not trusted to a check');
});
await check('--force reads a damaged ledger as empty, with a warning, and sends every page (#1016 round 3)', async () => {
  site('site-m', ['m1']);
  writeFileSync(join(proj, 'site-m', '.deploy-ledger.json'), '{"/m1": {"status": "li');
  const r = await run(['--content', 'site-m', '--concurrency', '1', '--force']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.err, /ledger .* unreadable/);
  assert.equal(ledgerOf('site-m')['/m1'].status, 'live');
});
await check('a forced batch halted by a 429 keeps a live page live in the ledger (#1016 round 3)', async () => {
  site('site-n', ['n1']);
  assert.equal((await run(['--content', 'site-n', '--concurrency', '1'])).code, 0);
  throttledPaths.add('/n1');
  const r = await run(['--content', 'site-n', '--concurrency', '1', '--force']);
  throttledPaths.delete('/n1');
  assert.equal(r.code, 4, r.out + r.err);
  const rec = ledgerOf('site-n')['/n1'];
  assert.equal(rec.status, 'live');
  assert.ok(rec.verifyPending, 'and the check it still owes');
});
await check('--force --paths leaves the rows of the pages it does not send as they were (#1016 round 3)', async () => {
  site('site-q', ['q1', 'q2']);
  assert.equal((await run(['--content', 'site-q', '--concurrency', '1'])).code, 0);
  const before = ledgerOf('site-q')['/q2'];
  writeFileSync(join(proj, 'site-q', 'paths.txt'), '/q1\n');
  const r = await run(['--content', 'site-q', '--concurrency', '1', '--force', '--paths', join(proj, 'site-q', 'paths.txt')]);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(ledgerOf('site-q')['/q2'], before);
});
await check('a --paths run reports and exits on its own pages: a row it did not touch, failed or pending, is not its failure (#1017 L2)', async () => {
  site('site-p', ['p1-held', 'p2']);
  throttledPaths.add('/p1-held');
  assert.equal((await run(['--content', 'site-p', '--concurrency', '1'])).code, 4, '/p1-held is left pending by a 429 halt');
  throttledPaths.delete('/p1-held');
  writeFileSync(join(proj, 'site-p', 'only-p2.txt'), '/p2\n');
  const r = await run(['--content', 'site-p', '--concurrency', '1', '--paths', join(proj, 'site-p', 'only-p2.txt')]);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.err, /done\. 1 ok, 0 failed\./);
});
// a row as a 429 halt on a --force run leaves it: status kept, and a verifyPending for bytes that are not the file's now
const staleRow = (dir, page) => {
  const l = ledgerOf(dir);
  l[page].verifyPending = { sha: 'older', org: ORG, repo: REPO, branch: BRANCH, tld: 'aem.live' };
  writeFileSync(join(proj, dir, '.deploy-ledger.json'), `${JSON.stringify(l, null, 2)}\n`);
};
await check('a page owed a new send stays owed when another page halts the batch before it starts (#1016 round 4)', async () => {
  site('site-x', ['x2']);
  assert.equal((await run(['--content', 'site-x', '--concurrency', '1'])).code, 0);
  staleRow('site-x', '/x2');
  site('site-x', ['x1-held']); // a new page, sent first, whose check gets 429s: the batch halts before /x2 starts
  throttledPaths.add('/x1-held');
  assert.equal((await run(['--content', 'site-x', '--concurrency', '1'])).code, 4);
  throttledPaths.delete('/x1-held');
  const owed = ledgerOf('site-x')['/x2'];
  assert.deepEqual([owed.sendPending, owed.verifyPending], [true, undefined], 'the ledger says so');
  const from = requests.length;
  const r = await run(['--content', 'site-x', '--concurrency', '1']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(touching(since(from), '/x2').filter((q) => q.method === 'PUT').length, 1, '/x2 is sent');
});
await check('a page whose new send halts on a 401 before it lands stays owed: the re-run sends it, never skips it as live (#1016 round 4)', async () => {
  site('site-y', ['y1-dead']);
  assert.equal((await run(['--content', 'site-y', '--concurrency', '1'], { token: FRESH_TOKEN })).code, 0);
  staleRow('site-y', '/y1-dead');
  assert.equal((await run(['--content', 'site-y', '--concurrency', '1', '--retries', '1'])).code, 3, 'the PUT gets 401s: token halt');
  assert.equal(ledgerOf('site-y')['/y1-dead'].status, 'live', 'the halt keeps the status');
  const from = requests.length;
  const r = await run(['--content', 'site-y', '--concurrency', '1'], { token: FRESH_TOKEN });
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(since(from).map((q) => q.method), ['PUT', 'POST', 'POST', 'GET']);
  assert.equal(ledgerOf('site-y')['/y1-dead'].sendPending, undefined);
});
await check('the same under --force: a page owed a new send that the batch does not reach is sent by the next run (#1016 round 4)', async () => {
  site('site-w2', ['w2']);
  assert.equal((await run(['--content', 'site-w2', '--concurrency', '1'])).code, 0);
  staleRow('site-w2', '/w2');
  site('site-w2', ['w1-held']);
  throttledPaths.add('/w1-held');
  assert.equal((await run(['--content', 'site-w2', '--concurrency', '1', '--force'])).code, 4);
  throttledPaths.delete('/w1-held');
  const from = requests.length;
  const r = await run(['--content', 'site-w2', '--concurrency', '1']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(touching(since(from), '/w2').filter((q) => q.method === 'PUT').length, 1, '/w2 is sent');
});
await check('an edited live page that --force sends, halted on a 401 before it lands, is sent by the next plain run, never skipped as live (#1016 round 4)', async () => {
  site('site-v2', ['v2-dead']);
  assert.equal((await run(['--content', 'site-v2', '--concurrency', '1'], { token: FRESH_TOKEN })).code, 0);
  writeFileSync(join(proj, 'site-v2', 'v2-dead.html'), '<div><h1>v2</h1><p>edited</p></div>\n');
  assert.equal((await run(['--content', 'site-v2', '--concurrency', '1', '--force', '--retries', '1'])).code, 3);
  const from = requests.length;
  const r = await run(['--content', 'site-v2', '--concurrency', '1'], { token: FRESH_TOKEN });
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(since(from).map((q) => q.method), ['PUT', 'POST', 'POST', 'GET'], 'the edited page is sent');
});
await check('a recovery that succeeds leaves no marker behind: the next plain run only checks the page (#1016 round 5)', async () => {
  site('site-u2', ['u2-dead']);
  const fresh = { token: FRESH_TOKEN };
  assert.equal((await run(['--content', 'site-u2', '--concurrency', '1'], fresh)).code, 0);
  throttledPaths.add('/u2-dead');
  assert.equal((await run(['--content', 'site-u2', '--concurrency', '1', '--force'], fresh)).code, 4, 'verifyPending, status live');
  throttledPaths.delete('/u2-dead');
  missingPaths.add('/u2-dead');
  assert.equal((await run(['--content', 'site-u2', '--concurrency', '1', '--retries', '1'])).code, 3, 'the check gets 404, the resend gets 401s');
  missingPaths.delete('/u2-dead');
  assert.equal((await run(['--content', 'site-u2', '--concurrency', '1'], fresh)).code, 0, 'the recovery check passes');
  const rec = ledgerOf('site-u2')['/u2-dead'];
  assert.deepEqual([rec.status, rec.verifyPending, rec.sendPending], ['live', undefined, undefined]);
  const from = requests.length;
  assert.equal((await run(['--content', 'site-u2', '--concurrency', '1'], fresh)).code, 0);
  assert.deepEqual(since(from).map((q) => `${q.method} ${q.url}`), ['GET /u2-dead.plain.html']);
});
await check('a 429 on the already-live check sends nothing and records nothing: the next run is the run that would have been (#1016 round 5)', async () => {
  site('site-t2', ['t2']);
  assert.equal((await run(['--content', 'site-t2', '--concurrency', '1'])).code, 0);
  const before = readFileSync(join(proj, 'site-t2', '.deploy-ledger.json'), 'utf8');
  throttledPaths.add('/t2');
  const from = requests.length;
  assert.equal((await run(['--content', 'site-t2', '--concurrency', '1'])).code, 4);
  throttledPaths.delete('/t2');
  assert.ok(since(from).every((q) => q.method === 'GET'), 'nothing sent');
  assert.equal(readFileSync(join(proj, 'site-t2', '.deploy-ledger.json'), 'utf8'), before, 'the ledger as it was');
});
await check('a forced batch that halts before a page leaves that page\'s row as it was (#1016 round 4)', async () => {
  site('site-z', ['z1-held', 'z2']);
  assert.equal((await run(['--content', 'site-z', '--concurrency', '1'])).code, 0);
  const before = ledgerOf('site-z')['/z2'];
  throttledPaths.add('/z1-held');
  assert.equal((await run(['--content', 'site-z', '--concurrency', '1', '--force'])).code, 4);
  throttledPaths.delete('/z1-held');
  assert.deepEqual(ledgerOf('site-z')['/z2'], before);
});
await check('a 429 and a 401 in the same batch: the token halt wins (exit 3, the refresh hint), and the 429 line is printed too (#1016 review)', async () => {
  // /a-held lands, then its check gets 429s; /b-dead-slow is in flight and its PUT gets 401s, after /a-held halted
  site('site-ab', ['a-held', 'b-dead-slow']);
  throttledPaths.add('/a-held');
  const r = await run(['--content', 'site-ab', '--concurrency', '2', '--retries', '1']);
  throttledPaths.delete('/a-held');
  assert.equal(r.code, 3, r.out + r.err);
  const halts = haltLines(r.err);
  assert.equal(halts.length, 2, r.err);
  assert.match(halts[0], /^HALT \/a-held 429 — /, 'the 429 line, first');
  assert.match(halts[1], /^HALT \/b-dead-slow 401 after 2 attempts — refresh DA_TOKEN and re-run: /, 'the token line, last: it decides the exit');
  assert.match(r.err, /halted on a 401 and a 429\./);
  const l = ledgerOf('site-ab');
  assert.ok(l['/a-held'].verifyPending, 'the 429 page still gets its check on the re-run');
  assert.equal(l['/b-dead-slow'].status, 'pending');
  const from = requests.length;
  const r2 = await run(['--content', 'site-ab', '--concurrency', '2'], { token: FRESH_TOKEN });
  assert.equal(r2.code, 0, r2.out + r2.err);
  assert.deepEqual(touching(since(from), '/a-held').map((q) => q.method), ['GET'], 'the re-run only checks the 429 page');
  assert.equal(touching(since(from), '/b-dead-slow').filter((q) => q.method === 'PUT').length, 1);
});
await check('a 401 first, then a 429 from a page already in flight: still exit 3, both HALT lines, the token one last (#1016 review)', async () => {
  // /a-dead gets 401s at once; /b-held-slow is in flight (slow PUT), lands, then its check gets 429s
  site('site-ba', ['a-dead', 'b-held-slow']);
  throttledPaths.add('/b-held-slow');
  const r = await run(['--content', 'site-ba', '--concurrency', '2', '--retries', '1']);
  throttledPaths.delete('/b-held-slow');
  assert.equal(r.code, 3, r.out + r.err);
  const halts = haltLines(r.err);
  assert.deepEqual(halts.map((h) => h.split(' ').slice(0, 3).join(' ')), ['HALT /b-held-slow 429', 'HALT /a-dead 401']);
});
await check('the already-live check on a re-run that gets a persisting 429 halts with exit 4 before any PUT', async () => {
  site('site-v', ['v1', 'v2']);
  assert.equal((await run(['--content', 'site-v', '--concurrency', '1'])).code, 0);
  throttled = true;
  const from = requests.length;
  const r = await run(['--content', 'site-v', '--concurrency', '1']);
  throttled = false;
  assert.equal(r.code, 4, r.out + r.err);
  assert.match(haltLines(r.err)[0] || '', /^HALT \/v2 429 — /, '/v1 may be refused alone; the 429 for /v2 blocks the host');
  assert.equal(since(from).filter((q) => q.method !== 'GET').length, 0, 'nothing sent to the admin API');
  assert.deepEqual(Object.values(ledgerOf('site-v')).map((x) => x.status), ['live', 'live']);
});
await check('a STARDUST_EDS_RPS that is not a number above 0 is a usage error (exit 2) before any request', async () => {
  site('site-w', ['w1']);
  const from = requests.length;
  const saved = process.env.STARDUST_EDS_RPS;
  process.env.STARDUST_EDS_RPS = '0';
  const r = await run(['--content', 'site-w']);
  if (saved === undefined) delete process.env.STARDUST_EDS_RPS; else process.env.STARDUST_EDS_RPS = saved;
  assert.equal(r.code, 2, r.out + r.err);
  assert.match(r.err, /STARDUST_EDS_RPS/);
  assert.equal(since(from).length, 0);
});

// ---- #1087: an unreadable file is its page's failure; any other error ends the run, its rows saved first -------------------
// Runs `args` with `p` held at its PUT until `until` (given the requests so far) is true or the run has ended.
const holding = async (p, args, until) => {
  let release; putGates.set(p, new Promise((r) => { release = r; }));
  const from = requests.length;
  const going = run(args);
  let ended = false; going.then(() => { ended = true; });
  const deadline = Date.now() + 20000;
  try {
    while (!ended && !until(since(from))) { assert.ok(Date.now() < deadline, `${p} held for 20 s`); await new Promise((r) => { setTimeout(r, 5); }); }
  } finally { release(); putGates.delete(p); }
  return going;
};
// Runs `fn` with `file` (or a folder) deleted when the server gets a request that ends with `url`.
const dropping = async (file, url, fn) => {
  const drop = (req) => { if (req.url.endsWith(url)) rmSync(file, { recursive: true, force: true }); };
  server.on('request', drop);
  try { return await fn(); } finally { server.off('request', drop); }
};
const putsOf = (reqs) => reqs.filter((q) => q.method === 'PUT').map((q) => q.url.slice(SRC.length, -'.html'.length));
const bodyOf = (reqs, p) => reqs.filter((q) => q.method === 'PUT' && q.url === `${SRC}${p}.html`).at(-1)?.parts[0].data.toString();

await check('a page file deleted during the run fails that page only: the pages before and after it are saved as live, exit 1, and the next run sends none of them again (#1087)', async () => {
  site('site-1087a', ['o1', 'o2', 'o3', 'o4']);
  const file = join(proj, 'site-1087a', 'o3.html');
  const r = await dropping(file, '/o2.html', () => run(['--content', 'site-1087a', '--concurrency', '1']));
  assert.equal(r.code, 1, r.err);
  const l = ledgerOf('site-1087a');
  assert.deepEqual(['/o1', '/o2', '/o3', '/o4'].map((p) => l[p]?.status), ['live', 'live', 'put-fail', 'live']);
  assert.match(l['/o3'].lastError, /^read ENOENT/);
  assert.match(r.err, /^\[deploy-batch\] done\. 3 ok, 1 failed\.$/m);
  assert.match(r.err, /^ {2}\/o3 {2}put-fail {2}read ENOENT/m);
  site('site-1087a', ['o3']);
  const from = requests.length;
  assert.equal((await run(['--content', 'site-1087a', '--concurrency', '1'])).code, 0);
  assert.deepEqual(putsOf(since(from)), ['/o3'], 'only the page that failed');
});
await check('an edited live page that --force sends while another page\'s file is gone is delivered; the page whose file is gone stays owed a send (#1087)', async () => {
  site('site-1087b', ['q1', 'q2', 'q3']);
  assert.equal((await run(['--content', 'site-1087b'])).code, 0);
  const edited = '<div><h1>q1</h1><p>edited</p></div>\n';
  writeFileSync(join(proj, 'site-1087b', 'q1.html'), edited);
  const from = requests.length;
  // /q1 is held until /q2 is delivered: the worker that sent /q2 then takes /q3
  const r = await dropping(join(proj, 'site-1087b', 'q3.html'), '/q2.html', () => holding('/q1', ['--content', 'site-1087b', '--concurrency', '2', '--force'], (reqs) => touching(reqs, '/q2.plain.html').length > 0));
  assert.equal(r.code, 1, r.err);
  const l = ledgerOf('site-1087b');
  assert.equal(bodyOf(since(from), '/q1'), edited);
  assert.equal(touching(since(from), `${LIVE}/q1`).length, 1, 'the edited page is published');
  assert.deepEqual([l['/q1'].status, l['/q1'].sendPending], ['live', undefined]);
  assert.deepEqual([l['/q3'].status, l['/q3'].sendPending], ['put-fail', true]);
});
await check('a log that cannot be written ends the run with exit 2, its rows saved first: a page that finished is live and not sent again, a page in flight stays owed a send (#1087)', async () => {
  site('site-1087c', ['s1']);
  assert.equal((await run(['--content', 'site-1087c'])).code, 0);
  site('site-1087c', ['s1', 's2', 's3']); // /s1 is live and edited, /s2 and /s3 are new
  const logDir = join(proj, 'site-1087c-log'); mkdirSync(logDir);
  // /s1 is held; the other worker finishes /s2, then the log's folder goes while it sends /s3, whose log line throws
  const r = await dropping(logDir, '/s3.html', () => holding('/s1', ['--content', 'site-1087c', '--concurrency', '2', '--force', '--log', 'site-1087c-log/log.jsonl'], () => false));
  assert.equal(r.code, 2, r.err);
  assert.match(r.err, /^\[1\/3\] OK {3}\/s2 \(live\)$/m);
  assert.match(r.err, /fatal: ENOENT.*log\.jsonl/);
  assert.doesNotMatch(r.err, /done\./);
  const l = ledgerOf('site-1087c');
  assert.equal(l['/s2']?.status, 'live', 'finished before the log broke');
  assert.deepEqual([l['/s1'].status, l['/s1'].sendPending], ['live', true], 'in flight when the run ended');
  const from = requests.length;
  assert.equal((await run(['--content', 'site-1087c'])).code, 0);
  assert.deepEqual(putsOf(since(from)), ['/s1'], 'only the page in flight: /s2 and /s3 had landed');
});
await check('a file that cannot be read at the verifyPending check fails its page only: the pages checked before it are saved, the others are sent (#1087)', async () => {
  site('site-1087d', ['t1-held', 't2-held']);
  for (const p of ['/t1-held', '/t2-held']) {
    throttledPaths.add(p);
    writeFileSync(join(proj, 'site-1087d-p.txt'), `${p}\n`);
    assert.equal((await run(['--content', 'site-1087d', '--paths', 'site-1087d-p.txt'])).code, 4);
    throttledPaths.delete(p);
  }
  site('site-1087d', ['t3']);
  const file = join(proj, 'site-1087d', 't2-held.html');
  const text = readFileSync(file);
  const r = await dropping(file, '/t1-held.plain.html', () => run(['--content', 'site-1087d', '--concurrency', '1']));
  const l = ledgerOf('site-1087d');
  assert.equal(r.code, 1, r.err);
  assert.deepEqual(['/t1-held', '/t2-held', '/t3'].map((p) => l[p]?.status), ['live', 'put-fail', 'live']);
  assert.match(l['/t2-held'].lastError, /^read ENOENT/);
  writeFileSync(file, text);
  const from = requests.length;
  assert.equal((await run(['--content', 'site-1087d'])).code, 0);
  assert.deepEqual(putsOf(since(from)), ['/t2-held']);
});

// ---- (g) #1055 --------------------------------------------------------------------------------------------
await check('--no-publish checks a page already live on aem.page, never on aem.live (#1055 item 3)', async () => {
  site('site-1055c', ['n1']);
  assert.equal((await run(['--content', 'site-1055c'])).code, 0);
  // the two delivery hosts apart: a preloaded fetch answers for both and logs the host; no request leaves the machine
  const hostsLog = join(proj, 'hosts.log');
  const preload = join(proj, 'two-hosts.mjs');
  writeFileSync(hostsLog, '');
  writeFileSync(preload, `import { appendFileSync } from 'node:fs';
const real = globalThis.fetch;
globalThis.fetch = (url, init) => {
  const { hostname } = new URL(url);
  if (hostname === '127.0.0.1') return real(url, init);
  appendFileSync(${JSON.stringify(hostsLog)}, hostname + '\\n');
  return Promise.resolve(hostname.endsWith('.aem.live') ? new Response('', { status: 429 }) : new Response('<div>delivered</div>'));
};
`);
  const from = requests.length;
  const r = await run(['--content', 'site-1055c', '--no-publish'], { env: { DEPLOY_VERIFY_ORIGIN: '', NODE_OPTIONS: `--import=${preload}` } });
  assert.deepEqual([...new Set(readFileSync(hostsLog, 'utf8').trim().split('\n'))], [`${BRANCH}--${REPO}--${ORG}.aem.page`], `exit ${r.code}\n${r.err}`);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(since(from), [], 'no admin call');
});
// Two runs on one ledger: the --paths /a run reads it, then waits on its PUT while the --paths /b run ends; then it ends.
const overlap = async (dir, a, runB) => {
  writeFileSync(join(proj, `${dir}-a.txt`), `${a}\n`);
  let release; putGates.set(a, new Promise((r) => { release = r; }));
  const from = requests.length;
  const slow = run(['--content', dir, '--paths', `${dir}-a.txt`]);
  let ended = false; slow.then(() => { ended = true; });
  const deadline = Date.now() + 20000;
  let b; let between;
  try {
    while (!since(from).some((q) => q.method === 'PUT' && q.url.endsWith(`${a}.html`))) {
      assert.ok(!ended && Date.now() < deadline, `the ${a} run never sent its PUT`);
      await new Promise((r) => { setTimeout(r, 5); });
    }
    b = await runB();
    between = ledgerOf(dir);
  } finally { release(); putGates.delete(a); }
  assert.equal((await slow).code, 0);
  return { b, between };
};
await check('two runs on one ledger, disjoint --paths: the slower one keeps the other\'s verifyPending, and the page is only checked again (#1055 item 4)', async () => {
  site('site-1055d', ['da', 'db']);
  writeFileSync(join(proj, 'site-1055d-b.txt'), '/db\n');
  const B = ['--content', 'site-1055d', '--paths', 'site-1055d-b.txt'];
  missingPaths.add('/db');
  assert.equal((await run(B)).code, 1, '/db has a row before both runs start: verify-fail');
  missingPaths.delete('/db');
  throttledPaths.add('/db');
  const { b, between } = await overlap('site-1055d', '/da', () => run(B));
  throttledPaths.delete('/db');
  assert.equal(b.code, 4, b.err);
  assert.ok(between['/db'].verifyPending, 'the /db run saved it');
  const kept = ledgerOf('site-1055d')['/db'];
  const from = requests.length;
  assert.equal((await run(B)).code, 0);
  assert.deepEqual(since(from).map((q) => q.method), ['GET'], `the page is only checked (its row after the /da run: ${JSON.stringify(kept)})`);
});
await check('… and keeps the other\'s sendPending: an edited page a 401 halted is sent by the next run, never skipped as live (#1055 item 4)', async () => {
  site('site-1055e', ['ea', 'eb-dead']);
  writeFileSync(join(proj, 'site-1055e-b.txt'), '/eb-dead\n');
  const B = ['--content', 'site-1055e', '--paths', 'site-1055e-b.txt'];
  const fresh = { token: FRESH_TOKEN };
  assert.equal((await run(B, fresh)).code, 0);
  writeFileSync(join(proj, 'site-1055e', 'eb-dead.html'), '<div><h1>eb</h1><p>edited</p></div>\n');
  const { b, between } = await overlap('site-1055e', '/ea', () => run([...B, '--force', '--retries', '1']));
  assert.equal(b.code, 3, b.err);
  assert.equal(between['/eb-dead'].sendPending, true);
  const from = requests.length;
  const r = await run(B, fresh);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(since(from).map((q) => q.method), ['PUT', 'POST', 'POST', 'GET'], `the edited page is sent\n${r.err}`);
});
await check('one page the host keeps refusing does not stop the re-run: the other pages are sent, it stays pending, exit 4 (#1055 item 1)', async () => {
  site('site-1055a', ['r1', 'r2-refused', 'r3', 'r4']);
  throttledPaths.add('/r2-refused');
  try {
    await run(['--content', 'site-1055a', '--concurrency', '1']);
    const before = ledgerOf('site-1055a')['/r2-refused'];
    const r = await run(['--content', 'site-1055a', '--concurrency', '1']);
    const l = ledgerOf('site-1055a');
    assert.deepEqual([l['/r3']?.status, l['/r4']?.status], ['live', 'live'], `the other pages are sent\n${r.err}`);
    assert.deepEqual(l['/r2-refused'], before, 'the refused page keeps its row');
    assert.equal(r.code, 4, r.err);
    assert.match(r.err, /1 page\(s\) not checked.*: \/r2-refused$/m);
    assert.match(r.err, /done\. 2 ok, 0 failed\./, 'and is not a failure');
  } finally { throttledPaths.delete('/r2-refused'); }
});
await check('the same for a page already live: the pages after it are sent, its row stays, exit 4 (#1055 item 1)', async () => {
  site('site-1055b', ['l1-refused']);
  assert.equal((await run(['--content', 'site-1055b'])).code, 0);
  const before = ledgerOf('site-1055b')['/l1-refused'];
  site('site-1055b', ['l2']);
  throttledPaths.add('/l1-refused');
  try {
    const r = await run(['--content', 'site-1055b', '--concurrency', '1']);
    const l = ledgerOf('site-1055b');
    assert.equal(l['/l2']?.status, 'live', `the new page is sent\n${r.err}`);
    assert.deepEqual(l['/l1-refused'], before);
    assert.equal(r.code, 4, r.err);
  } finally { throttledPaths.delete('/l1-refused'); }
});
await check('a refused page and a page that fails in one run: both are named, and the refused one decides the exit, 4 (#1055 item 1)', async () => {
  site('site-1055f', ['f1-refused']);
  assert.equal((await run(['--content', 'site-1055f'])).code, 0);
  site('site-1055f', ['f2-flaky']);
  throttledPaths.add('/f1-refused');
  const r = await run(['--content', 'site-1055f', '--retries', '1']);
  throttledPaths.delete('/f1-refused');
  assert.equal(r.code, 4, r.err);
  assert.match(r.err, /done\. 0 ok, 1 failed\./);
  assert.match(r.err, /^ {2}\/f2-flaky {2}put-fail/m);
  assert.match(r.err, /1 page\(s\) not checked.*: \/f1-refused$/m);
  assert.equal(haltLines(r.err).length, 0, 'the batch was not halted');
  assert.match(r.err, /Wait 10 minutes, then re-run: node .*--content site-1055f --retries 1$/m);
});

await check('live pages that redirect to another host, which is blocked: the other pages are sent, exit 4, and the blocked host gets one request per run (#1055 items 1 and 2)', async () => {
  let asked = 0;
  const other = createServer((req, res) => { asked += 1; res.writeHead(429, { 'retry-after': '120' }); res.end(); });
  await new Promise((r) => { other.listen(0, '127.0.0.1', r); });
  const moved = ['/g1-moved', '/g2-moved'];
  try {
    site('site-1055g', ['g1-moved', 'g2-moved']);
    assert.equal((await run(['--content', 'site-1055g'])).code, 0);
    const before = ledgerOf('site-1055g');
    site('site-1055g', ['g3', 'g4']);
    for (const p of moved) movedPaths.set(p, `http://127.0.0.1:${other.address().port}${p}`);
    for (const sent of [['/g3', '/g4'], []]) {
      asked = 0;
      const from = requests.length;
      const r = await run(['--content', 'site-1055g', '--concurrency', '1']);
      const l = ledgerOf('site-1055g');
      assert.deepEqual(since(from).filter((q) => q.method === 'PUT').map((q) => q.url), sent.map((p) => `${SRC}${p}.html`), r.err);
      assert.deepEqual([l['/g3']?.status, l['/g4']?.status], ['live', 'live']);
      for (const p of moved) assert.deepEqual(l[p], before[p]);
      assert.equal(r.code, 4, r.err);
      assert.equal(asked, 1, 'one request to the blocked host');
      assert.match(r.err, /2 page\(s\) not checked after a 429, kept as they were: \/g1-moved, \/g2-moved$/m);
    }
  } finally { for (const p of moved) movedPaths.delete(p); other.close(); }
});

await check('a page refused before another one blocks the host is named too, at both halts before sending: verifyPending and already live (#1055 item 1)', async () => {
  site('site-1055h', ['h1']);
  assert.equal((await run(['--content', 'site-1055h'])).code, 0);
  site('site-1055h', ['h2']);
  throttledPaths.add('/h2');
  assert.equal((await run(['--content', 'site-1055h'])).code, 4, '/h2 is sent and gets a verifyPending');
  for (const state of ['verifyPending', 'live']) {
    assert.equal(Boolean(ledgerOf('site-1055h')['/h2'].verifyPending), state === 'verifyPending');
    throttledPaths.add('/h1').add('/h2');
    const r = await run(['--content', 'site-1055h']);
    throttledPaths.delete('/h1'); throttledPaths.delete('/h2');
    assert.equal(r.code, 4, r.err);
    assert.match(r.err, /1 page\(s\) not checked after a 429, kept as they were: \/h1\nHALT \/h2 429 — /, state);
    assert.equal((await run(['--content', 'site-1055h'])).code, 0, 'the host answers again: /h2 is live');
  }
});

await check('a ledger damaged on disk during a run is written again with every row the run read, --force too (#1055 item 4)', async () => {
  site('site-1055i', ['i1', 'i2', 'i3']);
  assert.equal((await run(['--content', 'site-1055i'])).code, 0);
  writeFileSync(join(proj, 'site-1055i-1.txt'), '/i1\n');
  const file = join(proj, 'site-1055i', '.deploy-ledger.json');
  for (const force of [[], ['--force']]) {
    const before = ledgerOf('site-1055i');
    if (!force.length) { before['/i1'].status = 'verify-fail'; writeFileSync(file, JSON.stringify(before)); }
    let release; putGates.set('/i1', new Promise((r) => { release = r; }));
    const from = requests.length;
    const going = run(['--content', 'site-1055i', '--paths', 'site-1055i-1.txt', ...force]);
    const deadline = Date.now() + 20000;
    try {
      while (!since(from).some((q) => q.method === 'PUT')) { assert.ok(Date.now() < deadline, 'no PUT'); await new Promise((r) => { setTimeout(r, 5); }); }
      writeFileSync(file, '{"/i1": {"sta');
    } finally { release(); putGates.delete('/i1'); }
    const r = await going;
    assert.equal(r.code, 0, r.err);
    const l = ledgerOf('site-1055i');
    assert.deepEqual([l['/i1']?.status, l['/i2'], l['/i3']], ['live', before['/i2'], before['/i3']], `${force}\n${r.err}`);
    assert.match(r.err, /unreadable .* — every row this run read or changed is written over it/);
  }
});

await check('a refused page, then one 429 for the next one: the batch goes on, the next page is retried and the new one is sent (#1070 review)', async () => {
  site('site-1055j', ['a', 'b']);
  assert.equal((await run(['--content', 'site-1055j'])).code, 0);
  site('site-1055j', ['c']);
  throttledPaths.add('/a'); throttledOnce.add('/b');
  const r = await run(['--content', 'site-1055j']);
  throttledPaths.delete('/a');
  assert.equal(haltLines(r.err).length, 0, r.err);
  assert.match(r.err, /3 pages, 1 already live, 1 to drive/);
  assert.match(r.err, /1 page\(s\) not checked after a 429, kept as they were: \/a$/m);
  assert.equal(ledgerOf('site-1055j')['/c'].status, 'live');
  assert.equal(r.code, 4);
});

// ---- (h) #1076: a run saves after every fifth page and at the end -------------------------------------------
await check('a page this run saved as failed, then deployed by another run, stays live: a later save does not put the old row back (#1076)', async () => {
  site('site-1076a', ['k1', 'k2', 'k3', 'k4', 'k5', 'k6']);
  writeFileSync(join(proj, 'site-1076a-1.txt'), '/k1\n');
  const B = ['--content', 'site-1076a', '--paths', 'site-1076a-1.txt'];
  missingPaths.add('/k1');
  let saved; let b; let between;
  duringPut.set('/k6', async () => { saved = ledgerOf('site-1076a'); missingPaths.delete('/k1'); b = await run(B); between = ledgerOf('site-1076a'); });
  const r = await run(['--content', 'site-1076a', '--concurrency', '1']);
  duringPut.clear(); missingPaths.delete('/k1');
  assert.equal(saved?.['/k1'].status, 'verify-fail', r.err);
  assert.equal(b.code, 0, b.err);
  assert.deepEqual(ledgerOf('site-1076a')['/k1'], between['/k1'], 'the other run\'s row');
  assert.equal(ledgerOf('site-1076a')['/k6'].status, 'live');
  const from = requests.length;
  assert.equal((await run(B)).code, 0);
  assert.deepEqual(since(from).map((q) => q.method), ['GET'], 'the next run only checks the page');
});
await check('a page in flight while other pages trigger a save: its result is saved after it, with --force and at a 429 halt too (#1076)', async () => {
  const names = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'];
  site('site-1076b', names);
  const m1 = () => (existsSync(join(proj, 'site-1076b', '.deploy-ledger.json')) ? ledgerOf('site-1076b')['/m1'] : undefined);
  const inFlight = (row) => row?.status === 'pending' || row?.sendPending === true;
  for (const [how, force, code] of [['new page', [], 0], ['--force', ['--force'], 0], ['429 halt', ['--force'], 4]]) {
    let saved;
    duringPut.set('/m1', async () => {
      const deadline = Date.now() + 20000;
      while (!inFlight(saved) && Date.now() < deadline) { await new Promise((r) => { setTimeout(r, 5); }); saved = m1(); }
    });
    if (code === 4) throttledPaths.add('/m1');
    const r = await run(['--content', 'site-1076b', '--concurrency', '2', ...force]);
    duringPut.clear(); throttledPaths.delete('/m1');
    assert.equal(r.code, code, `${how}\n${r.err}`);
    assert.ok(inFlight(saved), `${how}: saved while in flight`);
    const l = ledgerOf('site-1076b');
    assert.deepEqual(names.map((n) => l[`/${n}`].status), names.map(() => 'live'), how);
    assert.equal(l['/m1'].sendPending, undefined, `${how}: nothing is owed`);
    assert.equal(Boolean(l['/m1'].verifyPending), code === 4, `${how}: the check is owed only after the halt`);
  }
});
await check('rows whose save failed are saved by the next one; rows saved before the ledger was damaged are written again (#1076)', async () => {
  const names = ['n1', 'n2', 'n3', 'n4', 'n5', 'n6'];
  site('site-1076c', names);
  const dir = join(proj, 'led-1076');
  for (const [how, hooks, message] of [
    // a file where the ledger's folder was: the lock cannot be taken
    ['failed save', { '/n5': async () => { renameSync(dir, `${dir}-aside`); writeFileSync(dir, ''); }, '/n6': async () => { rmSync(dir); renameSync(`${dir}-aside`, dir); } }, /^\[deploy-batch\] E[A-Z]+: /m],
    ['damaged after a save', { '/n6': async () => writeFileSync(join(dir, 'l.json'), '{"/n1') }, /^\[deploy-batch\] ledger on disk unreadable /m],
  ]) {
    rmSync(dir, { recursive: true, force: true }); mkdirSync(dir);
    for (const [p, during] of Object.entries(hooks)) duringPut.set(p, during);
    const r = await run(['--content', 'site-1076c', '--ledger', 'led-1076/l.json', '--concurrency', '1', '--force']);
    duringPut.clear();
    assert.equal(r.code, 0, `${how}\n${r.err}`);
    assert.match(r.err, message, how);
    const l = JSON.parse(readFileSync(join(dir, 'l.json'), 'utf8'));
    assert.deepEqual(names.map((n) => l[`/${n}`]?.status), names.map(() => 'live'), how);
  }
});

const many = (n, dead) => Array.from({ length: n }, (_, i) => `l${String(i).padStart(3, '0')}${i === dead ? '-dead' : ''}`);
const puts = (from) => since(from).filter((q) => q.method === 'PUT').map((q) => q.url.slice(SRC.length, -5)).sort();
await check('a forced batch of more than 150 pages goes on where it stopped; what changed or is not delivered is sent again; once it is whole, --force sends all again', async () => {
  const names = many(151, 80); site('site-large', names); const args = ['--content', 'site-large', '--force', '--retries', '1'];
  let from = requests.length; const r = await run(args); assert.equal(r.code, 3, r.err.slice(-600)); const first = puts(from).filter((p) => p !== '/l080-dead'); assert.ok(first.length > 70 && first.length < 90, String(first.length));
  writeFileSync(join(proj, 'site-large', 'l003.html'), '<div><h1>new words</h1></div>\n'); const led = ledgerOf('site-large'); led['/l007'].ts = new Date(Date.now() - 90000000).toISOString(); writeFileSync(join(proj, 'site-large', '.deploy-ledger.json'), JSON.stringify(led));
  putOk.delete('/l005'); from = requests.length; const r2 = await run(args, { token: FRESH_TOKEN }); assert.equal(r2.code, 0, r2.err.slice(-600)); assert.match(r2.err, new RegExp(`151 pages, 0 already live, ${first.length - 3} sent before this batch was stopped, ${154 - first.length} to drive`));
  assert.deepEqual(puts(from), names.map((n) => `/${n}`).filter((p) => !first.includes(p) || ['/l003', '/l005', '/l007'].includes(p)).sort()); assert.ok(Object.values(ledgerOf('site-large')).every((x) => x.status === 'live' && !x.forced));
  from = requests.length; assert.equal((await run(args, { token: FRESH_TOKEN })).code, 0); assert.equal(puts(from).length, 151, 'a new batch sends every page');
});
await check('up to 150 pages nothing of that: a forced batch that was stopped begins at the first page again', async () => {
  const names = many(150, 80); site('site-150', names); const args = ['--content', 'site-150', '--force', '--retries', '1'];
  assert.equal((await run(args)).code, 3); assert.ok(!Object.values(ledgerOf('site-150')).some((x) => x.forced)); const from = requests.length; const r = await run(args, { token: FRESH_TOKEN }); assert.equal(r.code, 0, r.err.slice(-600)); assert.equal(puts(from).length, 150); assert.doesNotMatch(r.err, /sent before/);
});
await check('--deadline-hint: 900 s up to 150 documents, 4 s for each above that, by --paths where it is given; nothing is sent and no token is needed', async () => {
  const from = requests.length; const asked = async (...a) => { const r = await run(['--deadline-hint', ...a], { token: null }); assert.equal(r.code, 0, r.err); return Number(r.out); };
  assert.equal(await asked('--content', 'site-150'), 900); writeFileSync(join(proj, 'list.txt'), `${Array.from({ length: 1470 }, (_, i) => `/p${i}`).join('\n')}\n`); assert.equal(await asked('--content', 'site-150', '--paths', 'list.txt'), 5880); assert.equal(await asked('--content', 'site-150', '--paths', 'list.txt', '--concurrency', '2'), 11760);
  assert.equal(since(from).length, 0);
});

await check('the token value never appears on stdout, stderr, in any ledger or any log', () => {
  assert.ok(allOutput.length > 20);
  for (const s of allOutput) for (const secret of SECRETS) assert.ok(!s.includes(secret), `token leaked to output: ${s.slice(0, 200)}`);
  const files = [];
  (function walk(d) { for (const e of readdirSync(d)) { const p = join(d, e); if (statSync(p).isDirectory()) walk(p); else if (/\.deploy-(ledger\.json|log\.jsonl)$/.test(e)) files.push(p); } })(proj);
  assert.ok(files.length >= 10, `ledgers and logs found: ${files.length}`);
  for (const f of files) { const text = readFileSync(f, 'utf8'); for (const secret of SECRETS) assert.ok(!text.includes(secret), `token leaked to ${f}`); }
});

server.close();
rmSync(proj, { recursive: true, force: true });
console.log(failed ? `\n${failed} failing` : '\ndeploy-batch: all checks passed');
process.exit(failed ? 1 : 0);
