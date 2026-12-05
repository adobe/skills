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
// per-page FAIL with exit 1, not a halt, and so is a request that never gets an HTTP answer; usage errors exit 2; --help; the
// reskin publish rule (a refused page is previewed, never published, HELD, exit 1; unreadable inputs exit 2 before any request); and that the token value never
// reaches stdout, stderr, a ledger or a log.
// Run: node <this file>.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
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
const putOk = new Set(); // pages whose fragment landed: the delivered origin answers 200 for these only
const previewHtml = new Map();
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
const server = createServer((req, res) => {
  const url = decodeURIComponent(req.url);
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    requests.push({ method: req.method, url, headers: req.headers, body, parts: req.method === 'PUT' ? parseMultipart(body, req.headers['content-type']) : [] });
    const auth = req.headers.authorization;
    const valid = auth === `Bearer ${TOKEN}` || auth === `Bearer ${FRESH_TOKEN}`;
    const fresh = auth === `Bearer ${FRESH_TOKEN}`;
    const reply = (status, text = '', headers = {}) => { res.writeHead(status, headers); res.end(text); };
    if (req.method === 'PUT' && url.startsWith(`${SRC}/`) && url.endsWith('.html')) {
      const p = url.slice(SRC.length, -'.html'.length);
      const n = bump('put', p);
      if (/put-sever$/.test(p)) { req.socket.destroy(); return undefined; } // the connection drops: no HTTP status at all
      if (/-dead$/.test(p) && !fresh) return reply(401, ''); // the token is dead until refreshed
      if (/burst$/.test(p) && n <= 2) return reply(401, ''); // a valid token answered 401 under a burst, then accepted
      if (/flaky$/.test(p)) return reply(503, 'unavailable');
      if (/recover$/.test(p) && n <= 2) return reply(503, 'unavailable');
      if (!valid) return reply(401, 'bad token');
      const created = () => { putOk.add(p); reply(201, '{}', { 'content-type': 'application/json' }); };
      if (/slow$/.test(p)) { setTimeout(created, 800); return undefined; }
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
      if (/dead-live$/.test(p) && !fresh) return reply(401, '');
      if (/burst-live$/.test(p) && n <= 2) return reply(401, '');
      if (!valid) return reply(401, 'bad token');
      return reply(200, '{}', { 'content-type': 'application/json' });
    }
    if (req.method === 'GET' && url.endsWith('.plain.html')) {
      const p = url.slice(0, -'.plain.html'.length);
      bump('verify', p);
      // an older version of a `-sever` page is still live: the delivered origin answers 200 for it
      return putOk.has(p) || /-sever$/.test(p) ? reply(200, '<div><p>delivered</p></div>', { 'content-type': 'text/html' }) : reply(404, 'not found');
    }
    if (req.method === 'GET' && previewHtml.has(url) && count.preview[url]) {
      return reply(200, previewHtml.get(url), { 'content-type': 'text/html' });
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
const run = (args, { token = TOKEN, tokenEnv = 'DA_TOKEN', imsTokenFile } = {}) => new Promise((resolve) => {
  const env = { ...process.env, DA_SOURCE_BASE: `${BASE}/source`, AEM_ADMIN_BASE: BASE, DEPLOY_VERIFY_ORIGIN: BASE };
  delete env.DA_TOKEN; delete env.ADOBE_IMS_TOKEN_FILE; if (token) env[tokenEnv] = token;
  if (imsTokenFile) env.ADOBE_IMS_TOKEN_FILE = imsTokenFile;
  const p = spawn(process.execPath, [SCRIPT, '--org', ORG, '--repo', REPO, '--branch', BRANCH, '--backoff-ms', '1', ...args], { cwd: proj, env });
  let out = ''; let err = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
  p.on('close', (code) => { allOutput.push(out, err); resolve({ code, out, err }); });
});
const ledgerOf = (dir) => JSON.parse(readFileSync(join(proj, dir, '.deploy-ledger.json'), 'utf8'));
const logOf = (dir) => readFileSync(join(proj, dir, '.deploy-log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const since = (from) => requests.slice(from);
const touching = (reqs, p) => reqs.filter((q) => q.url.includes(p));
const haltLines = (err) => err.split('\n').filter((l) => /^HALT /.test(l));
const scriptArg = `(?:'[^']+deploy-batch\\.mjs'|\\S+deploy-batch\\.mjs)`;
const rerunRe = (tokenEnv, tail) => new RegExp(`${tokenEnv}=<fresh token> node ${scriptArg} --org ${ORG} --repo ${REPO} --branch ${BRANCH} --backoff-ms 1 ${tail}$`, 'm');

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
await check('reskin publish rule: a page the rule refuses is previewed, never published (HELD line, ledger `previewed` + held, exit 1); others and non-state pages go live', async () => {
  site('site-r', ['r1', 'r2', 'nav']);
  const sd = join(proj, 'sd-r'); mkdirSync(join(sd, 'reskin'), { recursive: true }); mkdirSync(join(sd, 'rollout', 'coverage'), { recursive: true });
  writeFileSync(join(sd, 'state.json'), JSON.stringify({ flow: 'reskin', pages: [{ slug: 'r1', type: 't', status: 'migrated' }, { slug: 'r2', type: 't', status: 'migrated' }] }));
  writeFileSync(join(sd, 'reskin', 'ledger.json'), JSON.stringify({ pages: { r1: { status: 'gated', migratedStatus: 'gated' }, r2: { migratedStatus: 'failing' } }, handoff: { t: { archetype: 'r1' } } }));
  writeFileSync(join(sd, 'rollout', 'coverage', 'pages.json'), JSON.stringify({ pages: [{ slug: 'r1', path: '/r1' }, { slug: 'r2', path: '/r2/' }] }));
  const from = requests.length;
  const r = await run(['--content', 'site-r', '--stardust', 'sd-r']);
  assert.equal(r.code, 1, r.out + r.err);
  const reqs = since(from).map((q) => `${q.method} ${q.url}`);
  assert.ok(reqs.includes(`POST ${LIVE}/r1`) && reqs.includes(`POST ${LIVE}/nav`), 'publishable and non-state pages go live');
  assert.ok(reqs.includes(`POST ${PREVIEW}/r2`), 'the held page is previewed');
  assert.ok(!reqs.includes(`POST ${LIVE}/r2`), 'the held page is never published');
  assert.match(r.err, /^HELD \/r2 — r2: sibling gate failing/m);
  const l = ledgerOf('site-r'); assert.equal(l['/r2'].status, 'previewed'); assert.match(l['/r2'].held, /sibling gate failing/); assert.equal(l['/r1'].status, 'live');
  assert.doesNotMatch(r.err, /still live/, 'a page never published has no live copy to warn about');
  // A page published by an earlier run and held now keeps its old live copy: HELD says so, nothing is unpublished.
  writeFileSync(join(proj, 'site-r', '.deploy-ledger.json'), JSON.stringify({ ...l, '/r2': { ...l['/r2'], status: 'live' } }));
  const from2 = requests.length;
  const again = await run(['--content', 'site-r', '--stardust', 'sd-r']);
  assert.equal(again.code, 1, again.out + again.err);
  assert.match(again.err, /^HELD \/r2 — r2: sibling gate failing.* — an earlier version is still live on aem\.live; unpublishing it is the owner's decision$/m);
  assert.ok(!since(from2).some((q) => q.method === 'DELETE' || q.url === `${LIVE}/r2`), 'holding never publishes or unpublishes');
  assert.equal(ledgerOf('site-r')['/r2'].staleLive, true);
  const np = await run(['--content', 'site-r', '--stardust', 'sd-r', '--no-publish', '--force']); assert.equal(np.code, 0, '--no-publish holds nothing');
});
await check('reskin publish rule fails closed: an unreadable state.json, or a reskin run without coverage/pages.json, exits 2 before any request (live only)', async () => {
  site('site-rc', ['x1']);
  const sd = join(proj, 'sd-rc'); mkdirSync(sd, { recursive: true });
  writeFileSync(join(sd, 'state.json'), '{nope');
  let from = requests.length;
  let r = await run(['--content', 'site-rc', '--stardust', 'sd-rc']);
  assert.equal(r.code, 2, r.err); assert.match(r.err, /state\.json/); assert.deepEqual(since(from), []);
  writeFileSync(join(sd, 'state.json'), JSON.stringify({ flow: 'reskin', pages: [{ slug: 'x1', status: 'migrated' }] }));
  from = requests.length;
  r = await run(['--content', 'site-rc', '--stardust', 'sd-rc']);
  assert.equal(r.code, 2, r.err); assert.match(r.err, /coverage\/pages\.json/); assert.deepEqual(since(from), []);
});
function figmaReskin(slug) {
  const content = `site-${slug}`;
  const stardust = `sd-${slug}`;
  site(content, [slug]);
  const sd = join(proj, stardust);
  mkdirSync(join(sd, 'reskin'), { recursive: true });
  mkdirSync(join(sd, 'rollout', 'coverage'), { recursive: true });
  const figma = { regime: 'local', figmaVersion: 'pinned', coverageExcused: 0, join: 'PASS', geometry: 'PASS 2/2', ramp: 'PASS 12/12' };
  const deployed = { regime: 'preview', codeStamp: createHash('sha256').digest('hex').slice(0, 16), content: 'PASS', tokens: 'PASS', sanity: { verdict: 'PASS' }, parity: 'PASS', inherited: 'PASS', figma: { ...figma, regime: 'preview' } };
  writeFileSync(join(sd, 'state.json'), JSON.stringify({ flow: 'reskin', designSource: { url: 'figma:redacted' }, pages: [{ slug, type: 't', status: 'migrated' }] }));
  writeFileSync(join(sd, 'reskin', 'ledger.json'), JSON.stringify({ pages: { [slug]: { status: 'gated', migratedStatus: 'gated', migratedGates: { content: 'PASS' }, gates: { figma, deployed } } }, handoff: { t: { archetype: slug } } }));
  writeFileSync(join(sd, 'rollout', 'coverage', 'pages.json'), JSON.stringify({ pages: [{ slug, path: `/${slug}` }] }));
  return { sd, args: ['--content', content, '--stardust', stardust], stamp: deployed.codeStamp, ledger: () => JSON.parse(readFileSync(join(sd, 'reskin', 'ledger.json'), 'utf8')).pages[slug] };
}
const previewPage = (slug, extra = '') => previewHtml.set(`/${slug}`, `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><body class="appear"><main><div class="section" data-section-status="loaded">${FRAG[`/${slug}`]}${extra}</div></main></body>`);
await check('a passing local sibling with an unreadable real preview is held before the live request', async () => {
  const from = requests.length;
  const fx = figmaReskin('rf1');
  const r = await run(fx.args);
  assert.equal(r.code, 1, r.out + r.err);
  const reqs = since(from).map((q) => `${q.method} ${q.url}`);
  assert.ok(reqs.includes(`POST ${PREVIEW}/rf1`));
  assert.ok(!reqs.includes(`POST ${LIVE}/rf1`));
  assert.match(r.err, /^HELD \/rf1 — rf1: preview sanity/m);
  assert.equal(fx.ledger().migratedPreview, undefined, 'an unmeasurable preview records no evidence');
});

let playwright = true;
try { await import('playwright'); } catch { playwright = false; }
if (playwright) await check('a passing preview goes live without replacing the archetype sanity evidence', async () => {
  const { sd, args, stamp, ledger } = figmaReskin('rf2');
  const deployed = join(sd, '.work', 'reskin', 'gates', 'rf2', 'deployed');
  mkdirSync(deployed, { recursive: true });
  const archetypeSanity = join(deployed, 'sanity.json');
  const original = '{"verdict":"PASS","archetype":true}\n';
  writeFileSync(archetypeSanity, original);
  previewHtml.set('/rf2', `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><body class="appear"><main><div class="section" data-section-status="loaded">${FRAG['/rf2']}</div></main></body>`);
  const from = requests.length;
  const r = await run(args);
  assert.equal(r.code, 0, r.out + r.err);
  const seen = since(from).map((q) => `${q.method} ${q.url}`);
  assert.ok(seen.indexOf(`POST ${PREVIEW}/rf2`) < seen.indexOf('GET /rf2'));
  assert.ok(seen.includes(`POST ${LIVE}/rf2`) && seen.lastIndexOf('GET /rf2') < seen.indexOf(`POST ${LIVE}/rf2`));
  assert.equal(readFileSync(archetypeSanity, 'utf8'), original);
  const sanity = JSON.parse(readFileSync(join(deployed, 'publish', 'sanity.json'), 'utf8'));
  assert.equal(sanity.verdict, 'PASS');
  const own = ledger();
  assert.equal(own.migratedPreview.verdict, 'PASS'); assert.equal(own.migratedPreview.codeStamp, stamp);
  assert.equal(own.migratedStatus, 'gated'); assert.equal(own.migratedGates.preview.verdict, 'PASS');
});

const WIDE = '<div style="width:3000px;height:4px"></div>';
if (playwright) await check('a failing own preview is recorded as a repair round and holds the page; the same upload again does not spend another round', async () => {
  const { args, ledger } = figmaReskin('rf3');
  previewPage('rf3', WIDE);
  const from = requests.length;
  let r = await run(args);
  assert.equal(r.code, 1, r.out + r.err);
  assert.ok(!since(from).some((q) => q.method === 'POST' && q.url === `${LIVE}/rf3`), 'never published');
  assert.match(r.err, /^HELD \/rf3 — rf3: preview sanity .*overflow.*re-gate/m);
  let own = ledger();
  assert.equal(own.migratedPreview.verdict, 'FAIL'); assert.equal(own.migratedStatus, 'failing');
  assert.deepEqual(own.migratedRounds.map((x) => x.verdict), ['FAIL']);
  r = await run(args);
  assert.equal(r.code, 1, r.out + r.err);
  own = ledger();
  assert.deepEqual(own.migratedRounds.map((x) => x.verdict), ['FAIL'], 'the same upload replaces its round');
});

if (playwright) await check('--no-publish still measures and records a Figma page\'s own preview, and prints a failure without holding', async () => {
  const { args, ledger } = figmaReskin('rf4');
  previewPage('rf4', WIDE);
  const r = await run([...args, '--no-publish']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.err, /^PREVIEW SANITY \/rf4 — rf4: preview sanity/m);
  assert.doesNotMatch(r.err, /^HELD /m);
  assert.equal(ledger().migratedPreview.verdict, 'FAIL');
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
  assert.match(halts[0], new RegExp(`^HALT /g-dead 401 after 2 attempts — write a fresh token to ${esc(tokenFile)} and re-run: node ${scriptArg} --org ${ORG} --repo ${REPO} --branch ${BRANCH} --backoff-ms 1 --content site-f2 --retries 1 --token-file ${esc(tokenFile)}   \\(after writing the fresh token to ${esc(tokenFile)}\\)$`));
  assert.doesNotMatch(h.err, /<fresh token>|DA_TOKEN/);
  assert.equal(ledgerOf('site-f2')['/g-dead'].status, 'pending', 'never put-fail because of a 401');
  // an expired JWT in the file: exit 3 before any request, the line names the file
  writeFileSync(tokenFile, `${EXPIRED_JWT}\n`);
  const from2 = requests.length;
  const x = await run(['--content', 'site-f2', '--token-file', tokenFile], { token: null });
  assert.equal(x.code, 3, x.out + x.err);
  assert.equal(x.err.trim().split('\n').length, 1, x.err);
  assert.match(x.err, new RegExp(`^\\[deploy-batch\\] the token in ${esc(tokenFile)} is expired — its exp claim is ${new Date(EXPIRED_EXP * 1000).toISOString().replace(/[.]/g, '\\.')} \\(\\d+ min ago\\); nothing was sent\\. Refresh it and re-run: node ${scriptArg} .* --content site-f2 --token-file ${esc(tokenFile)}   \\(after writing the fresh token to ${esc(tokenFile)}\\)$`, 'm'));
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
