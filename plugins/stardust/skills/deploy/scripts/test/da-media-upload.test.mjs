#!/usr/bin/env node
// skills/deploy/scripts/test/da-media-upload.test.mjs — the da-media-upload.mjs contract against a
// local fake of the DA Source API (node http on a random port; no network): PUT method/path, the
// multipart field name and part content type, the Authorization header, 429-then-200 retry, the
// ledger skip on re-run (path + size), source-fetch 403 (bot wall) vs 404 (missing), a PUT 404,
// svg safety, the 401 policy (an expired JWT exits 3 before any request; the first upload runs alone;
// a 401 burst on a valid token is retried and lands; a 401 that persists through its retries on ANY
// file halts with exit 3 — ledger saved, in-flight uploads finish, the rest not attempted, nothing
// marked failed, one stderr line with the re-run command), the atomic ledger write, --dry-run, the token
// source (--token-env <NAME>, --token-file <path>: the expiry, halt and re-run lines name the variable or
// file, never the value; never both flags; a missing or empty file is a usage error; a dry run reads no
// file), usage errors (a value flag swallowing nothing or another --flag) — and that the token value
// never reaches stdout, stderr or the ledger.
// Run: node <this file>.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDF_MAX_BYTES, VIDEO_MAX_BYTES, classify, jwtExpiry, parseArgs, readManifest, webPath } from '../da-media-upload.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'da-media-upload.mjs');
const proj = mkdtempSync(join(tmpdir(), 'da-media-upload-test-'));
const TOKEN = `tok-${randomBytes(12).toString('hex')}`;
// JWT-shaped tokens for the preflight: header.payload.signature, base64url, the payload carrying exp.
const jwt = (claims) => `${Buffer.from('{"alg":"RS256"}').toString('base64url')}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.${randomBytes(16).toString('base64url')}`;
const EXPIRED_EXP = Math.floor(Date.now() / 1000) - 2 * 3600;
const EXPIRED_JWT = jwt({ exp: EXPIRED_EXP, sub: 'x', client_id: 'test' });
const FUTURE_JWT = jwt({ exp: Math.floor(Date.now() / 1000) + 3600, sub: 'x' });
const SECRETS = [TOKEN, EXPIRED_JWT, FUTURE_JWT];
const ORG = 'test-org'; const REPO = 'test-repo';
let failed = 0;
const picture = (n) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(n - 8)]); // what no file named .png may lack
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };
const allOutput = [];
const BUSY = '<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01 Transitional//EN">\n<HTML><HEAD><TITLE>ERROR: The request could not be satisfied</TITLE></HEAD></HTML>'; // the recorded case: saved as a picture

// ---- fake DA + fake source origin --------------------------------------------------------------------
const requests = [];
const putCount = {};
const duringPut = new Map(); // file name → an async function the PUT's answer waits for: the run has read the ledger by then
// The server's view of the client's concurrency: how many PUTs are in flight when each one arrives, and
// whether the deliberately slow first upload (/slow-first.png, held ~150 ms) was still being served.
let putInflight = 0; let slowInflight = false;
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
const server = createServer((req, res) => {
  const url = decodeURIComponent(req.url);
  const arrival = { inflight: 0, duringSlow: slowInflight };
  if (req.method === 'PUT') {
    putInflight += 1; arrival.inflight = putInflight;
    if (url.endsWith('/slow-first.png')) slowInflight = true;
    res.once('finish', () => { putInflight -= 1; });
  }
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    const rec = { method: req.method, url, headers: req.headers, body, parts: req.method === 'PUT' ? parseMultipart(body, req.headers['content-type']) : [], ...arrival };
    requests.push(rec);
    if (req.method === 'GET' && url.startsWith('/src/')) {
      if (url.endsWith('/missing.png')) { res.writeHead(404); res.end('not found'); return; }
      if (url.endsWith('/walled.png')) { res.writeHead(403); res.end('access denied'); return; }
      if (url.endsWith('/html.png')) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<html>challenge</html>'); return; }
      // over-limit videos: one declares its length (skipped before the body is read), one is chunked (skipped after)
      if (url.endsWith('/big.mp4')) { res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': String(VIDEO_MAX_BYTES + 1) }); res.end(Buffer.alloc(VIDEO_MAX_BYTES + 1)); return; }
      if (url.endsWith('/bigchunked.mp4')) { res.writeHead(200, { 'content-type': 'video/mp4' }); res.write(Buffer.alloc(VIDEO_MAX_BYTES)); res.end(Buffer.alloc(1)); return; }
      if (url.endsWith('.mp4')) { res.writeHead(200, { 'content-type': 'video/mp4' }); res.end(randomBytes(700)); return; }
      if (url.endsWith('/busy.webp')) { res.writeHead(200, { 'content-type': 'image/webp' }); res.end(BUSY); return; }
      res.writeHead(200, { 'content-type': 'image/png' }); res.end(FILES.ok); return;
    }
    // fake admin.hlx.page: preview/live of an uploaded video; a path containing `undelivered` answers 404
    if (req.method === 'POST' && url.startsWith('/hlx/')) {
      if (req.headers.authorization !== `Bearer ${TOKEN}`) { res.writeHead(401); res.end(); return; }
      if (url.includes('undelivered')) { res.writeHead(404); res.end('not found'); return; }
      if (url.includes('unauth')) { res.writeHead(401); res.end(''); return; }
      res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); return;
    }
    if (req.method !== 'PUT' || !url.startsWith(`/source/${ORG}/${REPO}/media/`)) { res.writeHead(405); res.end(); return; }
    putCount[url] = (putCount[url] || 0) + 1;
    if (url.endsWith('/a.png') && putCount[url] === 1) { res.writeHead(429, { 'retry-after': '0' }); res.end('slow down'); return; }
    if (/\/flaky\d*\.png$/.test(url) && putCount[url] < 3) { res.writeHead(503); res.end('unavailable'); return; }
    if (url.endsWith('/notfound.png')) { res.writeHead(404); res.end('no such org/repo'); return; }
    if (url.endsWith('/expired.png')) { res.writeHead(401); res.end(''); return; }
    // A valid token answered 401 under a burst: the first two PUTs for each burst*.png path, then 201.
    if (/\/burst\d*\.png$/.test(url) && putCount[url] <= 2) { res.writeHead(401); res.end(''); return; }
    if (req.headers.authorization !== `Bearer ${TOKEN}`) { res.writeHead(401); res.end('bad token'); return; }
    const created = () => { res.writeHead(201, { 'content-type': 'application/json' }); res.end('{}'); };
    if (url.endsWith('/slow-first.png')) { setTimeout(() => { slowInflight = false; created(); }, 150); return; }
    if (/\/par\d\.png$/.test(url)) { setTimeout(created, 30); return; }
    const during = duringPut.get(url.split('/').pop());
    if (during) { during().then(created, created); return; }
    created();
  });
});
await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
const BASE = `http://127.0.0.1:${server.address().port}`;

// ---- fixtures ---------------------------------------------------------------------------------------
const FILES = { a: picture(2048), b: picture(1500), c: picture(900), ok: picture(700), svg: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10v10z"/></svg>') };
const assets = join(proj, 'assets');
mkdirSync(join(assets, 'nested'), { recursive: true });
writeFileSync(join(assets, 'a.png'), FILES.a); writeFileSync(join(assets, 'b.jpg'), FILES.b); writeFileSync(join(assets, 'nested', 'c.webp'), FILES.c);
writeFileSync(join(assets, 'd.mp3'), randomBytes(300)); writeFileSync(join(assets, 'e.svg'), FILES.svg);
const LEDGER = join(proj, 'stardust', 'deploy', 'media-ledger.json');

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const run = (args, { token = TOKEN, extraEnv = {}, short = false } = {}) => new Promise((resolve) => { // short = as it is called: without the line of every file
  const env = { ...process.env, ...extraEnv }; delete env.DA_TOKEN; if (!('ADOBE_IMS_TOKEN_FILE' in extraEnv)) delete env.ADOBE_IMS_TOKEN_FILE; if (token) env.DA_TOKEN = token;
  const p = spawn(process.execPath, [SCRIPT, '--org', ORG, '--repo', REPO, '--admin-url', BASE, '--content-url', `${BASE}/content`, '--hlx-url', `${BASE}/hlx`, '--backoff-ms', '5', ...(short ? [] : ['--list']), ...args], { cwd: proj, env });
  let out = ''; let err = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
  p.on('close', (code) => { allOutput.push(out, err); resolve({ code, out, err }); });
});
const ledger = () => JSON.parse(readFileSync(LEDGER, 'utf8'));
const contentUrl = (name) => `${BASE}/content/${ORG}/${REPO}/media/brand/${name}`;

// ---- unit ---------------------------------------------------------------------------------------------
await check('token source: no flag and no DA_TOKEN falls back to ADOBE_IMS_TOKEN_FILE; DA_TOKEN, --token-env and --token-file win', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dmu-tok-')); const f = join(dir, 'ims'); writeFileSync(f, 'filetok\n');
  const argv = ['node', 'x', '--org', 'o', '--repo', 'r', '--scope', 's', '--dir', dir];
  const a = parseArgs(argv, { ADOBE_IMS_TOKEN_FILE: f }); assert.equal(a.tokenFile, f); assert.equal(a.token, 'filetok');
  assert.equal(parseArgs(argv, { DA_TOKEN: 'envtok', ADOBE_IMS_TOKEN_FILE: f }).token, 'envtok');
  assert.equal(parseArgs([...argv, '--token-env', 'X'], { X: 'xtok', ADOBE_IMS_TOKEN_FILE: f }).token, 'xtok');
  assert.equal(a.tokenVia, 'ADOBE_IMS_TOKEN_FILE');
  const x = parseArgs([...argv, '--token-env', 'X'], { X: 'xtok', ADOBE_IMS_TOKEN_FILE: f });
  assert.equal(x.tokenFile, undefined, 'an explicit --token-env never falls back to the file'); assert.equal(x.tokenEnv, 'X');
  assert.equal(parseArgs([...argv, '--dry-run'], {}).tokenEnv, 'DA_TOKEN');
  rmSync(dir, { recursive: true, force: true });
});
await check('classify: image types by extension, non-images skipped, unsafe svg refused', () => {
  assert.equal(classify('x.JPG').type, 'image/jpeg'); assert.equal(classify('x.webp').type, 'image/webp'); assert.equal(classify('x.avif').type, 'image/avif');
  assert.equal(classify('x.webm').skip, 'not-an-image'); assert.equal(classify('x.mp3').skip, 'not-an-image'); assert.equal(classify('x').skip, 'not-an-image');
  assert.equal(classify('x.svg', FILES.svg).type, 'image/svg+xml');
  assert.deepEqual(classify('x.MP4'), { ok: true, type: 'video/mp4', ownPath: true });
  assert.equal(classify('x.mp4', Buffer.alloc(VIDEO_MAX_BYTES)).ok, true);
  assert.equal(classify('x.mp4', Buffer.alloc(VIDEO_MAX_BYTES + 1)).skip, 'video-too-large');
  assert.deepEqual(classify('x.PDF', Buffer.from('%PDF-1.7\n')), { ok: true, type: 'application/pdf', ownPath: true });
  assert.equal(classify('x.pdf', Buffer.from('<!doctype html>')).fail, 'not-a-pdf');
  assert.equal(classify('x.pdf', { length: PDF_MAX_BYTES + 1 }).skip, 'pdf-too-large');
  assert.equal(classify('x.svg', Buffer.from('<svg><image href="data:image/png;base64,AAAA"/></svg>')).fail, 'svg-unsafe');
  assert.equal(classify('x.svg', Buffer.alloc(41 * 1024, 0x20)).fail, 'svg-unsafe');
});
await check('jwtExpiry: reads exp from a JWT payload; null for a non-JWT, a JWT without exp, or garbage segments', () => {
  assert.equal(jwtExpiry(EXPIRED_JWT), EXPIRED_EXP);
  assert.equal(jwtExpiry(jwt({ sub: 'x' })), null);
  assert.equal(jwtExpiry(TOKEN), null); assert.equal(jwtExpiry('a.b.c'), null); assert.equal(jwtExpiry('a.b'), null); assert.equal(jwtExpiry(undefined), null);
  assert.equal(jwtExpiry(`x.${Buffer.from('not json').toString('base64url')}.y`), null);
});
await check('readManifest: array, map and extract § Media shapes all reduce to {file, source, name}', () => {
  const p = join(proj, 'm.json');
  writeFileSync(p, JSON.stringify([{ file: 'assets/a.png', source: 'https://origin.example/a.png' }, { file: 'assets/b.jpg', name: 'hero.jpg' }]));
  assert.deepEqual(readManifest(p), [{ file: 'assets/a.png', source: 'https://origin.example/a.png', name: 'a.png' }, { file: 'assets/b.jpg', source: null, name: 'hero.jpg' }]);
  writeFileSync(p, JSON.stringify({ 'assets/a.png': 'https://origin.example/a.png', 'assets/b.jpg': { name: 'hero.jpg' } }));
  assert.deepEqual(readManifest(p).map((e) => [e.file, e.source, e.name]), [['assets/a.png', 'https://origin.example/a.png', 'a.png'], ['assets/b.jpg', null, 'hero.jpg']]);
  writeFileSync(p, JSON.stringify({ images: [{ src: 'https://origin.example/x.png?v=1', localPath: 'assets/x-1a2b.png', alt: 'x' }, { src: 'https://origin.example/y.png', localPath: null }] }));
  assert.deepEqual(readManifest(p), [{ file: 'assets/x-1a2b.png', source: 'https://origin.example/x.png?v=1', name: 'x-1a2b.png' }]);
});

// ---- --dir upload: PUT contract, retry, skip non-images ---------------------------------------------
await check('--dir uploads every image: PUT path, field `data`, content type, Authorization; 429 then 201 retried; mp3 skipped', async () => {
  const r = await run(['--scope', 'brand', '--dir', 'assets']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^OK assets\/a\.png -> \S+\/media\/brand\/a\.png \(after 2 attempts\)$/m);
  assert.match(r.out, new RegExp(`^OK assets/b\\.jpg -> ${contentUrl('b.jpg').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'));
  assert.match(r.out, /^OK assets\/nested\/c\.webp -> \S+\/media\/brand\/nested\/c\.webp$/m);
  assert.match(r.out, /^OK assets\/e\.svg -> \S+\/media\/brand\/e\.svg$/m);
  assert.match(r.out, /^SKIP assets\/d\.mp3 not-an-image \(only jpg\/jpeg\/png\/webp\/gif\/avif\/svg, mp4 and pdf are rehosted; other video and audio ship from the code origin\)$/m);
  assert.match(r.out, /^da-media-upload: 5 file\(s\) — 4 uploaded, 1 skipped \(1 not an image\), 0 failed · ledger stardust\/deploy\/media-ledger\.json$/m);
  const puts = requests.filter((q) => q.method === 'PUT');
  assert.equal(puts.length, 5, 'a.png twice (429 then 201) + b + c + e');
  const aPuts = puts.filter((q) => q.url === `/source/${ORG}/${REPO}/media/brand/a.png`);
  assert.equal(aPuts.length, 2);
  for (const q of aPuts) {
    assert.equal(q.headers.authorization, `Bearer ${TOKEN}`);
    assert.match(q.headers['content-type'], /^multipart\/form-data; boundary=/);
    assert.equal(q.parts.length, 1);
    assert.match(q.parts[0].headers, /Content-Disposition: form-data; name="data"; filename="a\.png"/i);
    assert.match(q.parts[0].headers, /Content-Type: image\/png/i);
    assert.ok(q.parts[0].data.equals(FILES.a), 'uploaded bytes equal the file');
  }
  const c = puts.find((q) => q.url.endsWith('/nested/c.webp')); assert.match(c.parts[0].headers, /Content-Type: image\/webp/i); assert.ok(c.parts[0].data.equals(FILES.c));
  assert.match(puts.find((q) => q.url.endsWith('/e.svg')).parts[0].headers, /Content-Type: image\/svg\+xml/i);
  assert.ok(!puts.some((q) => q.url.includes('d.mp3')), 'no PUT for the audio file');
});
await check('ledger records each upload (path, size, sha256, content url) and never the token', () => {
  const l = ledger();
  assert.deepEqual(Object.keys(l).sort(), ['media/brand/a.png', 'media/brand/b.jpg', 'media/brand/e.svg', 'media/brand/nested/c.webp']);
  const a = l['media/brand/a.png'];
  assert.equal(a.status, 'uploaded'); assert.equal(a.file, 'assets/a.png'); assert.equal(a.size, 2048); assert.match(a.sha256, /^[0-9a-f]{64}$/); assert.equal(a.attempts, 2); assert.equal(a.contentUrl, contentUrl('a.png')); assert.equal(a.contentType, 'image/png');
  assert.ok(!readFileSync(LEDGER, 'utf8').includes(TOKEN), 'token must not be written to the ledger');
  assert.ok(readFileSync(LEDGER, 'utf8').endsWith('}\n'), 'the ledger ends with a trailing newline');
  assert.deepEqual(readdirSync(dirname(LEDGER)), ['media-ledger.json'], 'the atomic write leaves no tmp file behind');
});

// ---- shared ledger: another cluster's rows survive this run's persist -------------------------------
await check('a row another uploader wrote to the shared ledger survives this run (lock + re-read + merge)', async () => {
  const before = JSON.parse(readFileSync(LEDGER, 'utf8'));
  const aKey = Object.keys(before).find((k) => k.endsWith('/brand/a.png'));
  const foreignKey = aKey.replace('/brand/a.png', '/other-cluster/z.png');
  writeFileSync(LEDGER, `${JSON.stringify({ ...before, [foreignKey]: { status: 'uploaded', file: 'assets/z.png', size: 1, by: 'cluster-2' } }, null, 2)}\n`);
  writeFileSync(join(assets, 'f.png'), FILES.a);
  try {
    const r = await run(['--scope', 'brand', '--dir', 'assets']);
    assert.equal(r.code, 0, r.out + r.err);
    assert.match(r.out, /^OK assets\/f\.png -> /m);
    const l = ledger();
    assert.equal(l[foreignKey].by, 'cluster-2', 'the other writer\'s row is kept');
    assert.equal(l[aKey.replace('/brand/a.png', '/brand/f.png')].status, 'uploaded');
    assert.deepEqual(readdirSync(dirname(LEDGER)), ['media-ledger.json'], 'no tmp file, no lock dir left');
  } finally {
    rmSync(join(assets, 'f.png'));
    const l = JSON.parse(readFileSync(LEDGER, 'utf8')); delete l[foreignKey]; delete l[aKey.replace('/brand/a.png', '/brand/f.png')];
    writeFileSync(LEDGER, `${JSON.stringify(l, null, 2)}\n`);
  }
});
await check('two runs at once on one ledger, different files: the slower one keeps the row the other changed, and the next run skips that file (#1069)', async () => {
  for (const n of ['one', 'two']) { mkdirSync(join(proj, n)); writeFileSync(join(proj, n, `${n}.png`), picture(60)); }
  const file = join(proj, 'shared-ledger.json');
  const rows = () => JSON.parse(readFileSync(file, 'utf8'));
  const args = (n) => ['--scope', 'both', '--dir', n, '--ledger', 'shared-ledger.json'];
  writeFileSync(file, JSON.stringify({ 'media/both/two.png': { status: 'failed', file: 'two/two.png' } }));
  let two; let between;
  duringPut.set('one.png', async () => { two = await run(args('two')); between = rows(); });
  const one = await run(args('one'));
  duringPut.delete('one.png');
  assert.equal(one.code, 0, one.out + one.err);
  assert.equal(two?.code, 0, two ? two.out + two.err : 'the first run never sent its PUT');
  assert.equal(between['media/both/two.png'].status, 'uploaded');
  assert.equal(rows()['media/both/one.png'].status, 'uploaded');
  assert.deepEqual(rows()['media/both/two.png'], between['media/both/two.png']);
  const from = requests.length;
  assert.match((await run(args('two'))).out, /^SKIP two\/two\.png already uploaded \(ledger\)/m);
  assert.equal(requests.length, from);
});
await check('a ledger damaged on disk during a run is written again with every row the run read, the changed ones on top; the next save writes only the changed ones again (#1069)', async () => {
  mkdirSync(join(proj, 'six')); // the ledger is saved after the fifth file and at the end
  for (let i = 1; i <= 6; i += 1) writeFileSync(join(proj, 'six', `s${i}.png`), picture(60));
  const file = join(proj, 'damaged-ledger.json');
  const row = { status: 'failed', file: 'two/two.png' };
  writeFileSync(file, JSON.stringify({ 'media/both/two.png': row, 'media/both/s1.png': { status: 'failed', file: 'six/s1.png' } }));
  let between;
  duringPut.set('s1.png', async () => writeFileSync(file, '{"media/both/two.png": {"sta'));
  duringPut.set('s6.png', async () => {
    between = JSON.parse(readFileSync(file, 'utf8'));
    writeFileSync(file, JSON.stringify({ ...between, 'media/both/two.png': { ...row, status: 'uploaded' } })); // another run's save
  });
  const r = await run(['--scope', 'both', '--dir', 'six', '--ledger', 'damaged-ledger.json', '--concurrency', '1']);
  duringPut.clear();
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual([between['media/both/s1.png'].status, between['media/both/two.png']], ['uploaded', row], r.err);
  assert.equal(JSON.parse(readFileSync(file, 'utf8'))['media/both/two.png'].status, 'uploaded');
  assert.match(r.err, /not readable JSON .* — every row this run read or changed is written over it/);
});
await check('a ledger deleted during a run, or replaced by JSON that is not an object, is written with the changed row only, and no message says it is unreadable (#1069)', async () => {
  const file = join(proj, 'gone-ledger.json');
  for (const [how, during] of [['deleted', async () => rmSync(file)], ['replaced by []', async () => writeFileSync(file, '[]')]]) {
    writeFileSync(file, JSON.stringify({ 'media/both/two.png': { status: 'uploaded', file: 'two/two.png' } }));
    duringPut.set('one.png', during);
    const r = await run(['--scope', 'both', '--dir', 'one', '--ledger', 'gone-ledger.json']);
    duringPut.delete('one.png');
    assert.equal(r.code, 0, r.out + r.err);
    const l = JSON.parse(readFileSync(file, 'utf8'));
    assert.deepEqual(Object.keys(l), ['media/both/one.png'], how);
    assert.equal(l['media/both/one.png'].status, 'uploaded', how);
    assert.equal(r.err, '', how);
  }
});
// The ledger is saved after every fifth file and at the end: with six files and --concurrency 1, the sixth PUT comes between the two saves.
const manifestOf = (file, names) => { writeFileSync(join(proj, file), JSON.stringify(names.map((n) => ({ file: `six/${n}` })))); return ['--scope', 'saves', '--manifest', file, '--concurrency', '1']; };
await check('a row is saved once: a file this run saved as failed and another run then uploaded stays uploaded (#1072 review)', async () => {
  const file = join(proj, 'once-ledger.json');
  const late = () => JSON.parse(readFileSync(file, 'utf8'))['media/saves/late.png'];
  let saved; let other; let uploaded;
  duringPut.set('s5.png', async () => {
    saved = late();
    writeFileSync(join(proj, 'six', 'late.png'), picture(60));
    other = await run([...manifestOf('late.json', ['late.png']), '--ledger', 'once-ledger.json']);
    uploaded = late();
  });
  const r = await run([...manifestOf('once.json', ['late.png', 's1.png', 's2.png', 's3.png', 's4.png', 's5.png']), '--ledger', 'once-ledger.json']);
  duringPut.clear(); rmSync(join(proj, 'six', 'late.png'), { force: true });
  assert.equal(r.code, 1, r.out + r.err);
  assert.equal(saved?.status, 'failed', 'the first save has the failure');
  assert.equal(other.code, 0, other.out + other.err);
  assert.equal(uploaded.status, 'uploaded');
  assert.deepEqual(late(), uploaded);
});
await check('a row that changes again after a save is saved again (#1072 review)', async () => {
  const file = join(proj, 'again-ledger.json');
  let saved;
  duringPut.set('s5.png', async () => { saved = JSON.parse(readFileSync(file, 'utf8')); writeFileSync(join(proj, 'six', 'late.png'), picture(60)); });
  await run([...manifestOf('again.json', ['late.png', 's1.png', 's2.png', 's3.png', 's4.png', 's5.png', 'late.png']), '--ledger', 'again-ledger.json']);
  duringPut.clear(); rmSync(join(proj, 'six', 'late.png'), { force: true });
  assert.equal(saved?.['media/saves/late.png'].status, 'failed');
  assert.equal(JSON.parse(readFileSync(file, 'utf8'))['media/saves/late.png'].status, 'uploaded');
});
await check('rows whose save failed are saved by the next one; rows saved before the ledger was damaged are written again (#1072 review)', async () => {
  const all = ['s1.png', 's2.png', 's3.png', 's4.png', 's5.png', 's6.png'];
  const dir = join(proj, 'led'); const file = join(dir, 'l.json');
  const old = { status: 'uploaded', file: 'two/two.png', size: 60 };
  for (const [how, hooks, message] of [
    // a file where the ledger's folder was: the lock cannot be taken
    ['failed save', { 's1.png': async () => { renameSync(dir, `${dir}-aside`); writeFileSync(dir, ''); }, 's6.png': async () => { rmSync(dir); renameSync(`${dir}-aside`, dir); } }, /^da-media-upload: E[A-Z]+: .*\n$/],
    ['damaged after a save', { 's6.png': async () => writeFileSync(file, '{"media') }, /^da-media-upload: ledger \S+ on disk is not readable JSON .*\n$/],
  ]) {
    rmSync(dir, { recursive: true, force: true }); mkdirSync(dir);
    writeFileSync(file, JSON.stringify({ 'media/both/two.png': old }));
    for (const [n, during] of Object.entries(hooks)) duringPut.set(n, during);
    const r = await run([...manifestOf('all.json', all), '--ledger', 'led/l.json']);
    duringPut.clear();
    assert.equal(r.code, 0, `${how}\n${r.out}${r.err}`);
    assert.match(r.err, message, how);
    const l = JSON.parse(readFileSync(file, 'utf8'));
    assert.deepEqual(l['media/both/two.png'], old, how);
    assert.deepEqual(all.map((n) => l[`media/saves/${n}`]?.status), all.map(() => 'uploaded'), how);
  }
});
await check('re-run skips every uploaded file (same path and size) without a request; a changed size re-uploads', async () => {
  const before = requests.length;
  const r = await run(['--scope', 'brand', '--dir', 'assets']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(requests.length, before, 'no network traffic on a fully-skipped re-run');
  for (const f of ['a.png', 'b.jpg', 'nested/c.webp', 'e.svg']) assert.match(r.out, new RegExp(`^SKIP assets/${f.replace('.', '\\.')} already uploaded \\(ledger\\) -> \\S+/media/brand/${f.replace('.', '\\.')}$`, 'm'));
  assert.match(r.out, /5 file\(s\) — 0 uploaded, 5 skipped \(1 not an image\), 0 failed/);
  writeFileSync(join(assets, 'b.jpg'), Buffer.concat([FILES.b, randomBytes(10)]));
  const r2 = await run(['--scope', 'brand', '--dir', 'assets']);
  assert.equal(r2.code, 0, r2.out + r2.err);
  assert.match(r2.out, /^OK assets\/b\.jpg -> /m); assert.match(r2.out, /^SKIP assets\/a\.png already uploaded/m);
  assert.equal(requests.length, before + 1); assert.equal(ledger()['media/brand/b.jpg'].size, 1510);
});

await check('a file that is no picture is refused by its first bytes, whatever its name, type or status say: not saved, not uploaded, and an earlier upload does not count', async () => {
  writeFileSync(join(assets, 'social.webp'), BUSY); const before = ledger(); const key = 'media/brand/social.webp';
  writeFileSync(LEDGER, JSON.stringify({ ...before, [key]: { status: 'uploaded', file: 'assets/social.webp', size: BUSY.length } }));
  writeFileSync(join(proj, 'busy.json'), JSON.stringify([{ file: 'assets/social.webp', source: `${BASE}/src/busy.webp` }, { file: 'assets/dl/busy.webp', source: `${BASE}/src/busy.webp` }]));
  const r = await run(['--scope', 'brand', '--manifest', 'busy.json']); assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^FAIL assets\/social\.webp not-a-picture \(a text, not a picture: ERROR: The request could not be satisfied .*\/src\/busy\.webp\)$/m);
  assert.match(r.out, /^FAIL assets\/dl\/busy\.webp not-a-picture \(\S+\/src\/busy\.webp answered 200 with a text, not a picture: ERROR: .* — not saved; ask again later\)$/m);
  assert.ok(!existsSync(join(assets, 'dl', 'busy.webp'))); assert.ok(!requests.some((q) => q.method === 'PUT' && /social|busy/.test(q.url))); assert.equal(ledger()[key].status, 'failed');
  rmSync(join(assets, 'social.webp')); writeFileSync(LEDGER, JSON.stringify(before));
  const kinds = { 'x.jpg': [0xff, 0xd8, 0xff, 0xe0], 'x.gif': [...Buffer.from('GIF89a')], 'x.webp': [...Buffer.from('RIFF0000WEBPVP8 ')], 'x.avif': [0, 0, 0, 0x20, ...Buffer.from('ftypavif')], 'x.svg': [...Buffer.from('<?xml version="1.0"?><!-- html --><svg viewBox="0 0 1 1"/>')] };
  for (const [n, b] of Object.entries(kinds)) assert.equal(classify(n, Buffer.from(b)).ok, true, n);
  assert.equal(classify('live.jpg', Buffer.from(kinds['x.webp'])).ok, true, 'a webp named .jpg is a picture'); for (const b of ['', '<html><svg></svg></html>', '{"error":1}']) assert.equal(classify('x.svg', Buffer.from(b)).fail, 'not-a-picture', b);
});

// ---- manifest: source fetch 403 vs 404, PUT 404, svg safety, missing local -----------------------------
await check('manifest: source 2xx is downloaded and uploaded; 403 = bot wall (not missing); 404 = missing; PUT 404; unsafe svg; no local+no source', async () => {
  writeFileSync(join(assets, 'notfound.png'), picture(100));
  writeFileSync(join(assets, 'bad.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><defs><pattern id="p"><image href="data:image/png;base64,iVBORw0KGgo="/></pattern></defs></svg>');
  const manifest = join(proj, 'manifest.json');
  writeFileSync(manifest, JSON.stringify([
    { file: 'assets/dl/ok.png', source: `${BASE}/src/ok.png` },
    { file: 'assets/dl/missing.png', source: `${BASE}/src/missing.png` },
    { file: 'assets/dl/walled.png', source: `${BASE}/src/walled.png` },
    { file: 'assets/dl/html.png', source: `${BASE}/src/html.png` },
    { file: 'assets/notfound.png' },
    { file: 'assets/bad.svg' },
    { file: 'assets/nolocal.png' },
    { file: 'assets/a.png', name: 'renamed/a-copy.png' },
  ]));
  const r = await run(['--scope', 'brand', '--manifest', 'manifest.json', '--concurrency', '2']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^OK assets\/dl\/ok\.png -> \S+\/media\/brand\/ok\.png$/m);
  assert.ok(existsSync(join(assets, 'dl', 'ok.png')) && readFileSync(join(assets, 'dl', 'ok.png')).equals(FILES.ok), 'fetched source saved to the manifest path');
  const src = requests.find((q) => q.method === 'GET' && q.url === '/src/ok.png'); assert.match(src.headers['user-agent'], /Mozilla/); assert.equal(src.headers.referer, `${BASE}/`);
  assert.match(r.out, /^FAIL assets\/dl\/missing\.png source 404 \(missing at origin — try the rendition\/delimiter repairs first, then omit; never substitute a placeholder\)$/m);
  assert.match(r.out, /^FAIL assets\/dl\/walled\.png source 403 \(bot wall: blocked when hot-linked, NOT missing — capture it in-page .* and re-run; never omit\)$/m);
  assert.match(r.out, /^FAIL assets\/dl\/html\.png source 200 \(answered text\/html, not image bytes\)$/m);
  assert.match(r.out, /^FAIL assets\/notfound\.png 404 \(org\/repo path not found on DA — check --org\/--repo\)$/m);
  assert.match(r.out, /^FAIL assets\/bad\.svg svg-unsafe \(embeds raster data/m);
  assert.match(r.out, /^FAIL assets\/nolocal\.png missing-local \(no such file and the manifest names no source\)$/m);
  assert.match(r.out, /^OK assets\/a\.png -> \S+\/media\/brand\/renamed\/a-copy\.png$/m); // a different DA path is a different ledger entry
  assert.match(r.out, /8 file\(s\) — 2 uploaded, 0 skipped \(0 not an image\), 6 failed/);
  assert.ok(!requests.some((q) => q.method === 'PUT' && /bad\.svg|missing\.png|walled\.png|html\.png|nolocal/.test(q.url)), 'nothing unsafe or unavailable was PUT');
  const l = ledger();
  assert.equal(l['media/brand/walled.png'].status, 'failed'); assert.match(l['media/brand/walled.png'].error, /^source 403/);
  assert.equal(l['media/brand/notfound.png'].httpStatus, 404);
});
await check('5xx is retried up to --retries then reported as FAIL with the attempt count', async () => {
  writeFileSync(join(assets, 'flaky.png'), picture(50)); writeFileSync(join(assets, 'flaky2.png'), picture(50));
  writeFileSync(join(proj, 'flaky.json'), JSON.stringify([{ file: 'assets/flaky.png' }])); writeFileSync(join(proj, 'flaky2.json'), JSON.stringify([{ file: 'assets/flaky2.png' }]));
  const r1 = await run(['--scope', 'brand', '--manifest', 'flaky.json', '--retries', '1']);
  assert.equal(r1.code, 1, r1.out + r1.err); assert.match(r1.out, /^FAIL assets\/flaky\.png 503 \(unavailable; 2 attempts\)$/m);
  const r2 = await run(['--scope', 'brand', '--manifest', 'flaky2.json', '--retries', '4']);
  assert.equal(r2.code, 0, r2.out + r2.err); assert.match(r2.out, /^OK assets\/flaky2\.png -> \S+ \(after 3 attempts\)$/m);
});
await check('a 401 that persists on the first upload halts the batch (after the retries): exit 3, nothing marked failed, ledger checkpointed, remaining files not attempted, one stderr line with the re-run command', async () => {
  for (const n of ['expired.png', 'z1.png', 'z2.png']) writeFileSync(join(assets, n), picture(40));
  writeFileSync(join(proj, 'halt.json'), JSON.stringify([{ file: 'assets/expired.png' }, { file: 'assets/z1.png' }, { file: 'assets/z2.png' }]));
  const before = requests.filter((q) => q.method === 'PUT').length;
  const r = await run(['--scope', 'brand', '--manifest', 'halt.json', '--concurrency', '1', '--retries', '0']);
  assert.equal(r.code, 3, r.out + r.err);
  assert.match(r.out, /^HALT assets\/expired\.png 401 \(unauthorized through 1 attempt — DA_TOKEN rejected; not recorded as failed, the re-run resumes here\)$/m);
  assert.doesNotMatch(r.out, /z1\.png|z2\.png|FAIL/); assert.match(r.out, /3 file\(s\) — 0 uploaded, 0 skipped \(0 not an image\), 0 failed, 3 not attempted/);
  assert.equal(r.err.trim().split('\n').length, 1, `one stderr line: ${r.err}`);
  assert.match(r.err, /^da-media-upload: DA_TOKEN rejected \(401 through 1 attempt on assets\/expired\.png, the lone first upload\): refresh DA_TOKEN in the environment and re-run the same command — the ledger skips what already uploaded: DA_TOKEN=<fresh token> node \S+da-media-upload\.mjs --org test-org --repo test-repo .* --scope brand --manifest halt\.json --concurrency 1 --retries 0$/m);
  assert.equal(requests.filter((q) => q.method === 'PUT').length, before + 1);
  assert.equal(ledger()['media/brand/expired.png'], undefined, 'a 401 never marks the file failed'); assert.equal(ledger()['media/brand/z1.png'], undefined);
  // The halt fires only once the retries are spent, and the first upload is alone even at --concurrency 4:
  // three attempts on expired.png, no PUT for z1/z2.
  const before2 = requests.filter((q) => q.method === 'PUT').length;
  const r2 = await run(['--scope', 'brand', '--manifest', 'halt.json', '--concurrency', '4', '--retries', '2', '--backoff-ms', '1']);
  assert.equal(r2.code, 3, r2.out + r2.err);
  assert.match(r2.out, /^HALT assets\/expired\.png 401 \(unauthorized through 3 attempts/m);
  assert.doesNotMatch(r2.out, /z1\.png|z2\.png|FAIL/); assert.match(r2.out, /0 failed, 3 not attempted/); assert.match(r2.err, /DA_TOKEN rejected \(401 through 3 attempts on assets\/expired\.png, the lone first upload\)/);
  const puts2 = requests.filter((q) => q.method === 'PUT').slice(before2);
  assert.equal(puts2.length, 3, 'three attempts on the first upload, then the halt');
  assert.ok(puts2.every((q) => q.url.endsWith('/expired.png') && q.inflight === 1), 'every attempt was the lone request in flight');
  assert.equal(ledger()['media/brand/expired.png'], undefined);
});
await check('an expired JWT in DA_TOKEN exits 3 before any request, naming the expiry and the re-run command; a JWT with a future exp is tried (and a wrong one halts on the first upload)', async () => {
  const before = requests.length; const ledgerBefore = readFileSync(LEDGER, 'utf8');
  const r = await run(['--scope', 'brand', '--manifest', 'halt.json'], { token: EXPIRED_JWT });
  assert.equal(r.code, 3, r.out + r.err);
  assert.equal(r.out, '', 'nothing on stdout — no file was attempted');
  assert.equal(r.err.trim().split('\n').length, 1, r.err);
  assert.match(r.err, new RegExp(`^da-media-upload: DA_TOKEN is expired — its exp claim is ${new Date(EXPIRED_EXP * 1000).toISOString().replace(/[.]/g, '\\.')} \\(\\d+ min ago\\); nothing was sent\\. Refresh it and re-run: DA_TOKEN=<fresh token> node \\S+da-media-upload\\.mjs --org test-org .* --manifest halt\\.json$`, 'm'));
  assert.equal(requests.length, before, 'no request left the process'); assert.equal(readFileSync(LEDGER, 'utf8'), ledgerBefore, 'the ledger is untouched');
  const dry = await run(['--scope', 'brand', '--manifest', 'halt.json', '--dry-run'], { token: EXPIRED_JWT });
  assert.equal(dry.code, 0, 'a dry run needs no token and never preflights it'); assert.match(dry.out, /^DRY assets\/expired\.png/m);
  const fut = await run(['--scope', 'brand', '--manifest', 'halt.json', '--retries', '1', '--backoff-ms', '1'], { token: FUTURE_JWT });
  assert.equal(fut.code, 3, fut.out + fut.err); assert.match(fut.out, /^HALT assets\/expired\.png 401 \(unauthorized through 2 attempts/m); assert.doesNotMatch(fut.err, /expired —/);
  assert.equal(requests.length, before + 2, 'the future-exp JWT reached the admin API (two attempts on the lone first upload)');
});

// ---- the 401 rule: burst on a valid token, first upload alone, persistent 401 after acceptance ---------
await check('a burst of 401s on a valid token does not halt: the first upload retries its 401 like a 429 and every file lands', async () => {
  const names = ['burst1.png', 'burst2.png', 'burst3.png'];
  for (const n of names) writeFileSync(join(assets, n), picture(40));
  writeFileSync(join(proj, 'burst.json'), JSON.stringify(names.map((n) => ({ file: `assets/${n}` }))));
  const before = requests.length;
  const r = await run(['--scope', 'brand', '--manifest', 'burst.json', '--concurrency', '4', '--retries', '3', '--backoff-ms', '1']);
  assert.equal(r.code, 0, r.out + r.err);
  for (const n of names) assert.match(r.out, new RegExp(`^OK assets/${n.replace('.', '\\.')} -> \\S+/media/brand/${n.replace('.', '\\.')} \\(after 3 attempts\\)$`, 'm'));
  assert.match(r.out, /3 file\(s\) — 3 uploaded, 0 skipped \(0 not an image\), 0 failed · ledger/);
  assert.doesNotMatch(r.out, /FAIL|halted|not attempted/); assert.equal(r.err, '', 'no halt instruction on stderr');
  assert.equal(requests.slice(before).filter((q) => q.method === 'PUT').length, 9, 'three PUTs per file: 401, 401, 201');
  const l = ledger();
  assert.ok(names.some((n) => l[`media/brand/${n}`].attempts > 1), 'the ledger records the retried attempts');
  for (const n of names) assert.equal(l[`media/brand/${n}`].status, 'uploaded');
});
await check('a 401 that persists after the token was accepted halts too (exit 3): finished files in the ledger, in-flight upload finishes, the rest not attempted, nothing marked failed', async () => {
  for (const n of ['burst4.png', 'expired.png', 'z3.png']) writeFileSync(join(assets, n), picture(40));
  writeFileSync(join(proj, 'late401.json'), JSON.stringify([{ file: 'assets/burst4.png' }, { file: 'assets/expired.png' }, { file: 'assets/z3.png' }]));
  const before = requests.length;
  const r = await run(['--scope', 'brand', '--manifest', 'late401.json', '--concurrency', '1', '--retries', '2', '--backoff-ms', '1']);
  assert.equal(r.code, 3, r.out + r.err);
  assert.match(r.out, /^OK assets\/burst4\.png -> \S+ \(after 3 attempts\)$/m);
  assert.match(r.out, /^HALT assets\/expired\.png 401 \(unauthorized through 3 attempts — DA_TOKEN rejected; not recorded as failed, the re-run resumes here\)$/m);
  assert.doesNotMatch(r.out, /z3\.png|FAIL/, 'the remaining file was not attempted');
  assert.match(r.out, /3 file\(s\) — 1 uploaded, 0 skipped \(0 not an image\), 0 failed, 2 not attempted · ledger/);
  assert.equal(r.err.trim().split('\n').length, 1, r.err);
  assert.match(r.err, /^da-media-upload: DA_TOKEN rejected \(401 through 3 attempts on assets\/expired\.png, after the token had been accepted earlier in this batch\): refresh DA_TOKEN .* re-run the same command — the ledger skips what already uploaded: DA_TOKEN=<fresh token> node \S+da-media-upload\.mjs --org test-org .* --manifest late401\.json --concurrency 1 --retries 2 --backoff-ms 1$/m);
  assert.equal(requests.slice(before).filter((q) => q.method === 'PUT').length, 3 + 3);
  const l = ledger();
  assert.equal(l['media/brand/burst4.png'].status, 'uploaded', 'the finished file is in the ledger');
  assert.equal(l['media/brand/expired.png'], undefined, 'never failed because of a 401'); assert.equal(l['media/brand/z3.png'], undefined);
  // In flight at the halt: with the pool open at 2, the slow upload beside expired.png is allowed to finish
  // (OK, in the ledger) while the files queued behind them are not attempted; a re-run resumes from there.
  const names = ['burst5.png', 'expired.png', 'slow-first.png', 'z4.png', 'z5.png'];
  for (const n of names) writeFileSync(join(assets, n), picture(40));
  writeFileSync(join(proj, 'late401b.json'), JSON.stringify(names.map((n) => ({ file: `assets/${n}` }))));
  const before2 = requests.length;
  const r2 = await run(['--scope', 'late', '--manifest', 'late401b.json', '--concurrency', '2', '--retries', '2', '--backoff-ms', '1']);
  assert.equal(r2.code, 3, r2.out + r2.err);
  assert.match(r2.out, /^OK assets\/burst5\.png/m); assert.match(r2.out, /^OK assets\/slow-first\.png -> \S+\/media\/late\/slow-first\.png$/m);
  assert.match(r2.out, /^HALT assets\/expired\.png 401 \(unauthorized through 3 attempts/m);
  assert.doesNotMatch(r2.out, /z4\.png|z5\.png|FAIL/);
  assert.match(r2.out, /5 file\(s\) — 2 uploaded, 0 skipped \(0 not an image\), 0 failed, 3 not attempted/);
  assert.equal(requests.slice(before2).filter((q) => q.method === 'PUT').length, 3 + 3 + 1, 'burst5 ×3, expired ×3, slow-first ×1 — nothing for z4/z5');
  const l2 = ledger();
  assert.equal(l2['media/late/burst5.png'].status, 'uploaded'); assert.equal(l2['media/late/slow-first.png'].status, 'uploaded');
  assert.equal(l2['media/late/expired.png'], undefined); assert.equal(l2['media/late/z4.png'], undefined);
  assert.ok(readFileSync(LEDGER, 'utf8').endsWith('}\n')); assert.deepEqual(readdirSync(dirname(LEDGER)), ['media-ledger.json'], 'no tmp file after the halt checkpoint');
});
await check('the first upload runs alone: no other PUT arrives while it is in flight, the rest use the pool concurrency', async () => {
  const names = ['slow-first.png', 'par1.png', 'par2.png', 'par3.png', 'par4.png'];
  for (const n of names) writeFileSync(join(assets, n), picture(40));
  writeFileSync(join(proj, 'alone.json'), JSON.stringify(names.map((n) => ({ file: `assets/${n}` }))));
  const before = requests.length;
  const r = await run(['--scope', 'brand', '--manifest', 'alone.json', '--concurrency', '4']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /5 file\(s\) — 5 uploaded, 0 skipped \(0 not an image\), 0 failed/);
  const puts = requests.slice(before).filter((q) => q.method === 'PUT');
  assert.equal(puts.length, 5);
  assert.ok(puts[0].url.endsWith('/slow-first.png'), `the first manifest entry is the first PUT (got ${puts[0].url})`);
  assert.equal(puts[0].inflight, 1); assert.equal(puts[0].duringSlow, false);
  assert.deepEqual(puts.slice(1).filter((q) => q.duringSlow).map((q) => q.url), [], 'no PUT arrived while the first upload was being served');
  const peak = Math.max(...puts.slice(1).map((q) => q.inflight));
  assert.ok(peak >= 2, `the remaining uploads ran concurrently (peak in-flight ${peak})`);
});

// ---- token source: --token-env <NAME>, --token-file <path> --------------------------------------------
await check('--token-env <NAME> reads the token from that variable (DA_TOKEN ignored); the expiry, HALT and re-run lines name the variable; an unset variable is a usage error', async () => {
  writeFileSync(join(assets, 'env1.png'), picture(40));
  writeFileSync(join(proj, 'env.json'), JSON.stringify([{ file: 'assets/env1.png' }]));
  const r = await run(['--scope', 'brand', '--manifest', 'env.json', '--token-env', 'MEDIA_TOKEN'], { token: null, extraEnv: { MEDIA_TOKEN: TOKEN } });
  assert.equal(r.code, 0, r.out + r.err); assert.match(r.out, /^OK assets\/env1\.png -> /m);
  const miss = await run(['--scope', 'brand', '--manifest', 'env.json', '--token-env', 'MEDIA_TOKEN'], { token: TOKEN });
  assert.equal(miss.code, 2, miss.out + miss.err); assert.match(miss.err, /MEDIA_TOKEN is not set in the environment/);
  const h = await run(['--scope', 'brand', '--manifest', 'halt.json', '--token-env', 'MEDIA_TOKEN', '--retries', '0'], { token: null, extraEnv: { MEDIA_TOKEN: TOKEN } });
  assert.equal(h.code, 3, h.out + h.err);
  assert.match(h.out, /^HALT assets\/expired\.png 401 \(unauthorized through 1 attempt — MEDIA_TOKEN rejected; not recorded as failed, the re-run resumes here\)$/m);
  assert.match(h.err, /^da-media-upload: MEDIA_TOKEN rejected \(401 through 1 attempt on assets\/expired\.png, the lone first upload\): refresh MEDIA_TOKEN in the environment and re-run the same command — the ledger skips what already uploaded: MEDIA_TOKEN=<fresh token> node \S+da-media-upload\.mjs .* --token-env MEDIA_TOKEN --retries 0$/m);
  const x = await run(['--scope', 'brand', '--manifest', 'halt.json', '--token-env', 'MEDIA_TOKEN'], { token: null, extraEnv: { MEDIA_TOKEN: EXPIRED_JWT } });
  assert.equal(x.code, 3, x.out + x.err); assert.match(x.err, /^da-media-upload: MEDIA_TOKEN is expired — its exp claim is .* Refresh it and re-run: MEDIA_TOKEN=<fresh token> node /);
});
await check('--token-file <path> reads the token from the file once at start (trailing newline ignored; DA_TOKEN ignored); the expiry, HALT and re-run lines name the file and carry no variable; both flags, a missing or an empty file are usage errors; a dry run reads no file', async () => {
  const tokenFile = join(proj, 'da-token'); writeFileSync(tokenFile, `${TOKEN}\n`);
  writeFileSync(join(assets, 'file1.png'), picture(40)); writeFileSync(join(proj, 'file.json'), JSON.stringify([{ file: 'assets/file1.png' }]));
  const r = await run(['--scope', 'brand', '--manifest', 'file.json', '--token-file', tokenFile], { token: null });
  assert.equal(r.code, 0, r.out + r.err); assert.match(r.out, /^OK assets\/file1\.png -> /m);
  assert.equal(requests.filter((q) => q.method === 'PUT').at(-1).headers.authorization, `Bearer ${TOKEN}`, 'the file value without its newline');
  const h = await run(['--scope', 'brand', '--manifest', 'halt.json', '--token-file', tokenFile, '--retries', '0'], { token: null });
  assert.equal(h.code, 3, h.out + h.err);
  assert.match(h.out, new RegExp(`^HALT assets/expired\\.png 401 \\(unauthorized through 1 attempt — the token in ${esc(tokenFile)} rejected; not recorded as failed, the re-run resumes here\\)$`, 'm'));
  assert.match(h.err, new RegExp(`^da-media-upload: the token in ${esc(tokenFile)} rejected \\(401 through 1 attempt on assets/expired\\.png, the lone first upload\\): write a fresh token to ${esc(tokenFile)} and re-run the same command — the ledger skips what already uploaded: node \\S+da-media-upload\\.mjs .* --token-file ${esc(tokenFile)} --retries 0   \\(after writing the fresh token to ${esc(tokenFile)}\\)$`, 'm'));
  assert.doesNotMatch(h.err, /<fresh token>|DA_TOKEN/);
  writeFileSync(tokenFile, EXPIRED_JWT);
  const x = await run(['--scope', 'brand', '--manifest', 'halt.json', '--token-file', tokenFile], { token: null });
  assert.equal(x.code, 3, x.out + x.err); assert.match(x.err, new RegExp(`^da-media-upload: the token in ${esc(tokenFile)} is expired — its exp claim is `)); assert.doesNotMatch(x.err, /DA_TOKEN/);
  const both = await run(['--scope', 'brand', '--manifest', 'file.json', '--token-file', tokenFile, '--token-env', 'X'], { token: null });
  assert.equal(both.code, 2, both.err); assert.match(both.err, /at most one of --token-env \/ --token-file/);
  const missing = await run(['--scope', 'brand', '--manifest', 'file.json', '--token-file', join(proj, 'no-such-token')], { token: TOKEN });
  assert.equal(missing.code, 2, missing.err); assert.match(missing.err, /cannot read --token-file .*no-such-token/);
  writeFileSync(tokenFile, '  \n');
  const empty = await run(['--scope', 'brand', '--manifest', 'file.json', '--token-file', tokenFile], { token: null });
  assert.equal(empty.code, 2, empty.err); assert.match(empty.err, /--token-file .* is empty/);
  const dry = await run(['--scope', 'dry-file', '--manifest', 'file.json', '--token-file', join(proj, 'no-such-token'), '--dry-run'], { token: null }); // a new scope: no ledger row to skip on
  assert.equal(dry.code, 0, dry.out + dry.err); assert.match(dry.out, /^DRY assets\/file1\.png -> \S+\/media\/dry-file\/file1\.png/m); assert.equal(dry.err, '', 'a dry run never reads the token file');
  const noval = await run(['--scope', 'brand', '--manifest', 'file.json', '--token-env'], { token: TOKEN }); assert.equal(noval.code, 2); assert.match(noval.err, /--token-env needs a value/);
  const badname = await run(['--scope', 'brand', '--manifest', 'file.json', '--token-env', 'not a name'], { token: TOKEN }); assert.equal(badname.code, 2); assert.match(badname.err, /--token-env needs an environment variable name/);
  const help = await run(['--help']); assert.match(help.out, /--token-env <NAME>/); assert.match(help.out, /--token-file <path>/);
});

// ---- dry run, usage ----------------------------------------------------------------------------------
await check('--scope is relative to media/: a scope that starts with media/ is a usage error (the folder would double to media/media/<name>), nothing is sent', async () => {
  const before = requests.length;
  const r = await run(['--scope', 'media/hero', '--dir', 'assets']);
  assert.equal(r.code, 2, r.out + r.err);
  assert.match(r.err, /--scope is relative to media\//); assert.match(r.err, /media\/media\//);
  assert.equal(requests.length, before, 'no request left the process');
  allOutput.push(r.out, r.err);
});
// ---- video (#161): mp4 up to 36 MB is uploaded, then previewed + published itself; author the root-relative path
const videos = join(proj, 'videos');
mkdirSync(videos, { recursive: true });
const CLIP = randomBytes(4096);
writeFileSync(join(videos, 'clip.mp4'), CLIP); writeFileSync(join(videos, 'undelivered.mp4'), randomBytes(500));
const VLEDGER = join(proj, 'video-ledger.json');
await check('video: PUT as video/mp4, then preview + live of the file itself on --branch; OK prints the root-relative path; a failed preview is FAIL, not OK', async () => {
  const before = requests.length;
  const r = await run(['--scope', 'home', '--dir', 'videos', '--ledger', 'video-ledger.json', '--branch', 'feat']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^OK videos\/clip\.mp4 -> \/media\/home\/clip\.mp4 \(video: preview \+ live; author this root-relative path\)$/m);
  assert.match(r.out, /^FAIL videos\/undelivered\.mp4 preview 404 \(uploaded to DA but not delivered/m);
  assert.doesNotMatch(r.out, /content\/test-org\/test-repo\/media\/home\/clip\.mp4/, 'the content.da.live URL of a video is never printed to author');
  const mine = requests.slice(before);
  const put = mine.find((q) => q.method === 'PUT' && q.url.endsWith('/media/home/clip.mp4'));
  assert.match(put.parts[0].headers, /Content-Type: video\/mp4/i); assert.ok(put.parts[0].data.equals(CLIP));
  const posts = mine.filter((q) => q.method === 'POST' && q.url.includes('/clip.mp4')).map((q) => q.url);
  assert.deepEqual(posts, [`/hlx/preview/${ORG}/${REPO}/feat/media/home/clip.mp4`, `/hlx/live/${ORG}/${REPO}/feat/media/home/clip.mp4`]);
  const l = JSON.parse(readFileSync(VLEDGER, 'utf8'));
  assert.equal(l['media/home/clip.mp4'].status, 'uploaded'); assert.equal(l['media/home/clip.mp4'].authorUrl, '/media/home/clip.mp4');
  assert.deepEqual(l['media/home/clip.mp4'].delivered, ['preview', 'live']);
  assert.equal(l['media/home/undelivered.mp4'].status, 'failed');
});
await check('PDF: stored under its web name, previewed and published itself, its root-relative path is what is authored; a page saved as .pdf is refused', async () => {
  const dir = join(proj, 'pdfs'); mkdirSync(dir); writeFileSync(join(dir, 'Annual_Report.pdf'), '%PDF-1.4\nx'); writeFileSync(join(dir, 'page.pdf'), '<!doctype html><p>sign in</p>'); const before = requests.length;
  const r = await run(['--scope', 'files', '--dir', 'pdfs']); assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^OK pdfs\/Annual_Report\.pdf -> \/media\/files\/annual-report\.pdf \(pdf: preview \+ live; author this root-relative path; stored as/m);
  assert.match(r.out, /^FAIL pdfs\/page\.pdf not-a-pdf/m);
  assert.deepEqual(requests.slice(before).map((q) => `${q.method} ${q.url}`), [`PUT /source/${ORG}/${REPO}/media/files/annual-report.pdf`, `POST /hlx/preview/${ORG}/${REPO}/main/media/files/annual-report.pdf`, `POST /hlx/live/${ORG}/${REPO}/main/media/files/annual-report.pdf`]);
});
await check('video: re-run skips a delivered video; --no-publish previews only and never calls live; an over-limit mp4 is SKIP video-too-large with no request', async () => {
  let before = requests.length;
  const r = await run(['--scope', 'home', '--dir', 'videos', '--ledger', 'video-ledger.json', '--branch', 'feat']);
  assert.match(r.out, /^SKIP videos\/clip\.mp4 already uploaded \(ledger\) -> \/media\/home\/clip\.mp4$/m);
  assert.ok(!requests.slice(before).some((q) => q.url.includes('/clip.mp4')), 'nothing re-sent for a delivered video');
  const v2 = join(proj, 'videos2'); mkdirSync(v2, { recursive: true });
  writeFileSync(join(v2, 'p.mp4'), randomBytes(800));
  before = requests.length;
  const r2 = await run(['--scope', 'home', '--dir', 'videos2', '--ledger', 'video-ledger.json', '--no-publish']);
  assert.equal(r2.code, 0, r2.out + r2.err);
  assert.match(r2.out, /^OK videos2\/p\.mp4 -> \/media\/home\/p\.mp4 \(video: preview; author/m);
  assert.deepEqual(requests.slice(before).filter((q) => q.method === 'POST').map((q) => q.url), [`/hlx/preview/${ORG}/${REPO}/main/media/home/p.mp4`]);
  const v3 = join(proj, 'videos3'); mkdirSync(v3, { recursive: true });
  writeFileSync(join(v3, 'big.mp4'), Buffer.alloc(VIDEO_MAX_BYTES + 1));
  before = requests.length;
  const r3 = await run(['--scope', 'home', '--dir', 'videos3', '--ledger', 'video-ledger.json']);
  assert.equal(r3.code, 0, r3.out + r3.err);
  assert.match(r3.out, /^SKIP videos3\/big\.mp4 video-too-large \(\d+ bytes is over the 36 MB/m);
  assert.equal(requests.length, before, 'no request for an over-limit video');
  rmSync(v3, { recursive: true, force: true });
});
await check('video: webPath gives the name the preview resolves; an underscore/uppercase mp4 is stored, previewed and printed under it', async () => {
  assert.equal(webPath('main-mvisual_video01.mp4'), 'main-mvisual-video01.mp4');
  assert.equal(webPath('Hero Clip__02.MP4'), 'hero-clip-02.mp4');
  assert.equal(webPath('sub_Dir/A_b.mp4'), 'sub_Dir/a-b.mp4', 'folders resolve as is');
  assert.equal(webPath('clip.mp4'), 'clip.mp4');
  const v4 = join(proj, 'videos4'); mkdirSync(v4, { recursive: true });
  writeFileSync(join(v4, 'Main_Video01.mp4'), randomBytes(600));
  const before = requests.length;
  const r = await run(['--scope', 'home', '--dir', 'videos4', '--ledger', 'video-ledger.json']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^OK videos4\/Main_Video01\.mp4 -> \/media\/home\/main-video01\.mp4 \(video: preview \+ live; author this root-relative path; stored as main-video01\.mp4, the name the preview resolves — update links that use Main_Video01\.mp4\)$/m);
  const urls = requests.slice(before).map((q) => `${q.method} ${q.url}`);
  assert.deepEqual(urls, [`PUT /source/${ORG}/${REPO}/media/home/main-video01.mp4`, `POST /hlx/preview/${ORG}/${REPO}/main/media/home/main-video01.mp4`, `POST /hlx/live/${ORG}/${REPO}/main/media/home/main-video01.mp4`]);
});
await check('video: an over-limit mp4 fetched from a manifest source is SKIP video-too-large (declared length or chunked) and saved outside the project; its smaller copy goes up with the same command, nothing is fetched twice — never PUT, never an image-style OK', async () => {
  const m = join(proj, 'vmanifest.json');
  writeFileSync(m, JSON.stringify([{ file: 'fetched/big.mp4', source: `${BASE}/src/big.mp4` }, { file: 'fetched/bigchunked.mp4', source: `${BASE}/src/bigchunked.mp4` }, { file: 'fetched/small_One.mp4', source: `${BASE}/src/small.mp4` }]));
  const before = requests.length;
  const r = await run(['--scope', 'home', '--manifest', 'vmanifest.json', '--ledger', 'video-ledger.json']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^SKIP fetched\/big\.mp4 video-too-large \(\d+ bytes is over the 36 MB/m);
  assert.match(r.out, /^SKIP fetched\/bigchunked\.mp4 video-too-large/m);
  assert.match(r.out, /^OK fetched\/small_One\.mp4 -> \/media\/home\/small-one\.mp4 \(video: preview \+ live/m);
  assert.match(r.out, /3 file\(s\) — 1 uploaded, 2 skipped \(0 not an image, 2 over the size limit\), 0 failed/);
  const puts = requests.slice(before).filter((q) => q.method === 'PUT').map((q) => q.url);
  assert.deepEqual(puts, [`/source/${ORG}/${REPO}/media/home/small-one.mp4`]);
  const saved = [...r.out.matchAll(/^SKIP (fetched\/big(?:chunked)?\.mp4) .* It is saved as (.+): write the smaller copy to \1, then run this again\)$/gm)].map((x) => x[2]); assert.equal(saved.length, 2, r.out);
  for (const f of saved) { assert.equal(statSync(f).size, VIDEO_MAX_BYTES + 1); assert.ok(f.startsWith(tmpdir()) && !f.startsWith(proj)); }
  assert.ok(!existsSync(join(proj, 'fetched', 'big.mp4')), 'nothing too large in the project');
  writeFileSync(join(proj, 'fetched', 'big.mp4'), randomBytes(900)); const from = requests.length; const again = await run(['--scope', 'home', '--manifest', 'vmanifest.json', '--ledger', 'video-ledger.json']);
  assert.match(again.out, /^OK fetched\/big\.mp4 -> \/media\/home\/big\.mp4/m); assert.match(again.out, /^SKIP fetched\/bigchunked\.mp4 video-too-large/m); assert.ok(!requests.slice(from).some((q) => q.url.startsWith('/src/')), 'nothing asked for again');
  for (const f of saved) rmSync(f, { force: true });
});
await check('video: a 401 that persists on the preview POST halts the batch (exit 3, HALT, not failed, the rest not attempted)', async () => {
  const v5 = join(proj, 'videos5'); mkdirSync(v5, { recursive: true });
  writeFileSync(join(v5, 'a-unauth.mp4'), picture(400)); writeFileSync(join(v5, 'b-unauth.mp4'), picture(400)); writeFileSync(join(v5, 'c.png'), picture(300));
  const r = await run(['--scope', 'home', '--dir', 'videos5', '--ledger', 'video-ledger.json', '--retries', '1']);
  assert.equal(r.code, 3, r.out + r.err);
  assert.match(r.out, /^HALT videos5\/a-unauth\.mp4 preview 401 \(unauthorized through 2 attempts/m);
  assert.doesNotMatch(r.out, /^FAIL/m); assert.doesNotMatch(r.out, /b-unauth|c\.png/);
  assert.match(r.out, /3 file\(s\) — 0 uploaded, 0 skipped \(0 not an image\), 0 failed, 3 not attempted/);
  assert.match(r.err, /rejected \(preview 401 through 2 attempts/);
  const l = JSON.parse(readFileSync(VLEDGER, 'utf8'));
  assert.equal(l['media/home/a-unauth.mp4'], undefined, 'never recorded as failed');
});
await check('video: --scope is kept verbatim (the preview resolves folder names as is; only the file name takes its web form)', async () => {
  const v6 = join(proj, 'videos6'); mkdirSync(v6, { recursive: true });
  writeFileSync(join(v6, 'Clip_A.mp4'), randomBytes(300));
  const before = requests.length;
  const r = await run(['--scope', 'My_Scope.v2', '--dir', 'videos6', '--ledger', 'video-ledger.json']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^OK videos6\/Clip_A\.mp4 -> \/media\/My_Scope\.v2\/clip-a\.mp4 /m);
  const urls = requests.slice(before).map((q) => `${q.method} ${q.url}`);
  assert.deepEqual(urls, [`PUT /source/${ORG}/${REPO}/media/My_Scope.v2/clip-a.mp4`, `POST /hlx/preview/${ORG}/${REPO}/main/media/My_Scope.v2/clip-a.mp4`, `POST /hlx/live/${ORG}/${REPO}/main/media/My_Scope.v2/clip-a.mp4`]);
});
await check('video: two files with one web name (Clip_A.mp4, clip-a.mp4) — the first keeps the path, the second FAILs name-collision with no request and no ledger write; a dry run shows it too', async () => {
  const v7 = join(proj, 'videos7'); mkdirSync(v7, { recursive: true });
  writeFileSync(join(v7, 'Clip_A.mp4'), randomBytes(300)); writeFileSync(join(v7, 'clip-a.mp4'), randomBytes(301));
  const dry = await run(['--scope', 'dup', '--dir', 'videos7', '--dry-run'], { token: null });
  assert.equal(dry.code, 1, dry.out + dry.err);
  assert.match(dry.out, /^FAIL videos7\/clip-a\.mp4 name-collision \(stored as media\/dup\/clip-a\.mp4, which videos7\/Clip_A\.mp4 already takes/m);
  const before = requests.length;
  const r = await run(['--scope', 'dup', '--dir', 'videos7', '--ledger', 'video-ledger.json']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^OK videos7\/Clip_A\.mp4 -> \/media\/dup\/clip-a\.mp4 /m);
  assert.match(r.out, /^FAIL videos7\/clip-a\.mp4 name-collision \(stored as media\/dup\/clip-a\.mp4, which videos7\/Clip_A\.mp4 already takes in this batch — rename one of them and re-run\)$/m);
  assert.match(r.out, /2 file\(s\) — 1 uploaded, 0 skipped \(0 not an image\), 1 failed/);
  const puts = requests.slice(before).filter((q) => q.method === 'PUT').map((q) => q.url);
  assert.deepEqual(puts, [`/source/${ORG}/${REPO}/media/dup/clip-a.mp4`]);
  const rec = JSON.parse(readFileSync(VLEDGER, 'utf8'))['media/dup/clip-a.mp4'];
  assert.equal(rec.status, 'uploaded'); assert.equal(rec.file, 'videos7/Clip_A.mp4'); assert.equal(rec.size, 300, 'the ledger row is the first file\'s');
});
await check('--dry-run needs no token, sends nothing, writes nothing', async () => {
  const before = requests.length; const ledgerBefore = readFileSync(LEDGER, 'utf8'); const mtime = statSync(LEDGER).mtimeMs;
  const r = await run(['--scope', 'other', '--dir', 'assets', '--dry-run'], { token: null });
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^DRY assets\/a\.png -> \S+\/media\/other\/a\.png \(2048 bytes\)$/m); assert.match(r.out, /^SKIP assets\/d\.mp3 not-an-image/m);
  assert.match(r.out, /dry-run$/m); assert.doesNotMatch(r.out, /ledger/);
  assert.equal(requests.length, before); assert.equal(readFileSync(LEDGER, 'utf8'), ledgerBefore); assert.equal(statSync(LEDGER).mtimeMs, mtime);
});
await check('usage errors exit 2: missing --org/--repo/--scope, both or neither input, no DA_TOKEN, unknown flag, bad dir/manifest/scope', async () => {
  const bad = async (args, re, opts) => { const r = await run(args, opts); assert.equal(r.code, 2, `${args.join(' ')}: ${r.out}${r.err}`); assert.match(r.err, re); };
  const p = spawn(process.execPath, [SCRIPT, '--repo', REPO, '--scope', 's', '--dir', 'assets'], { cwd: proj, env: { ...process.env, DA_TOKEN: TOKEN } });
  const noOrg = await new Promise((resolve) => { let err = ''; p.stderr.on('data', (d) => { err += d; }); p.on('close', (code) => resolve({ code, err })); });
  assert.equal(noOrg.code, 2); assert.match(noOrg.err, /--org is required/); allOutput.push(noOrg.err);
  await bad(['--scope', 's', '--dir', 'assets', '--manifest', 'manifest.json'], /exactly one of --dir or --manifest/);
  await bad(['--scope', 's'], /exactly one of --dir or --manifest/);
  await bad(['--dir', 'assets'], /--scope is required/);
  await bad(['--scope', 's', '--dir', 'assets'], /DA_TOKEN is not set/, { token: null });
  await bad(['--scope', 's', '--dir', 'assets', '--bogus'], /unknown argument --bogus/);
  await bad(['--scope', 's', '--dir', 'no-such-dir'], /is not a directory/);
  await bad(['--scope', 's', '--manifest', 'no-such.json'], /cannot read manifest/);
  writeFileSync(join(proj, 'empty.json'), '[]'); await bad(['--scope', 's', '--manifest', 'empty.json'], /lists no entries/);
  await bad(['--scope', '../escape', '--dir', 'assets'], /--scope must be a path segment/);
  await bad(['--scope', 's', '--dir', 'assets', '--concurrency', '0'], /--concurrency needs a number ≥ 1/);
  // a value flag swallows nothing: followed by another --flag or by the end of the line it is a usage error naming the flag
  await bad(['--scope', '--dir', 'assets'], /--scope needs a value \(got --dir\)/);
  await bad(['--scope', 's', '--dir', 'assets', '--ledger', '--dry-run'], /--ledger needs a value \(got --dry-run\)/);
  await bad(['--scope', 's', '--dir'], /--dir needs a value$/m);
  await bad(['--scope', 's', '--dir', 'assets', '--concurrency', '--retries', '2'], /--concurrency needs a value \(got --retries\)/);
  const help = await run(['--help']); assert.equal(help.code, 0); assert.match(help.out, /Usage: DA_TOKEN=… node da-media-upload\.mjs/);
});
await check('what is printed is what needs a reader: no line for an image that went well, every line in the named file, and one line when there was nothing new', async () => {
  const LIST = 'stardust/.work/deploy/media-upload.txt'; const list = () => readFileSync(join(proj, LIST), 'utf8').trim().split('\n').sort(); const dir = join(proj, 'quiet'); mkdirSync(dir, { recursive: true }); for (let i = 0; i < 12; i += 1) writeFileSync(join(dir, `q${i}.png`), Buffer.concat([FILES.a, randomBytes(8)]));
  const args = ['--scope', 'quiet', '--dir', 'quiet']; const r = await run(args, { short: true }); assert.equal(r.code, 0, r.out + r.err); assert.equal(r.out.trim().split('\n').length, 1, r.out); assert.match(r.out, /12 file\(s\) — 12 uploaded, 0 skipped/); assert.ok(r.out.includes(LIST)); assert.ok(r.out.includes(`authored as ${BASE}/content/${ORG}/${REPO}/media/quiet/<file>`), r.out);
  assert.equal(list().length, 12); assert.match(list()[0], /^OK quiet\/q0\.png -> \S+\/media\/quiet\/q0\.png$/);
  const again = await run(args, { short: true }); assert.equal(again.code, 0); assert.match(again.out, /^da-media-upload: nothing new, all 12 file\(s\) are uploaded already · ledger \S+ · every file: \S+media-upload\.txt\n$/); assert.ok(list().every((l) => /^SKIP \S+ already uploaded/.test(l)) && list().length === 12);
  writeFileSync(join(dir, 'sound.mp3'), randomBytes(300)); writeFileSync(join(dir, 'page.png'), '<!doctype html><title>Busy</title>'); writeFileSync(join(dir, 'new.png'), Buffer.concat([FILES.a, randomBytes(9)]));
  const mixed = await run(args, { short: true }); assert.equal(mixed.code, 1, 'the exit code is what it was'); assert.deepEqual(mixed.out.trim().split('\n').map((l) => l.split(' ').slice(0, 2).join(' ')).sort(), ['FAIL quiet/page.png', 'SKIP quiet/sound.mp3', 'da-media-upload: 15']); assert.equal(list().length, 15);
});
await check('a list that cannot be written: every line is printed, none is lost', async () => {
  rmSync(join(proj, 'stardust', '.work'), { recursive: true, force: true }); writeFileSync(join(proj, 'stardust', '.work'), 'a file'); const r = await run(['--scope', 'quiet', '--dir', 'quiet'], { short: true }); rmSync(join(proj, 'stardust', '.work')); assert.equal(r.out.match(/^SKIP quiet\/q\d+\.png already uploaded/gm).length, 12); assert.doesNotMatch(r.out, /every file/);
});
await check('the token value never appears in any stdout or stderr', () => {
  assert.ok(allOutput.length > 10);
  for (const s of allOutput) for (const secret of SECRETS) assert.ok(!s.includes(secret), `token leaked: ${s.slice(0, 200)}`);
  assert.ok(!readFileSync(LEDGER, 'utf8').includes(EXPIRED_JWT) && !readFileSync(LEDGER, 'utf8').includes(FUTURE_JWT));
});

server.close();
rmSync(proj, { recursive: true, force: true });
console.log(failed ? `\n${failed} failing` : '\nda-media-upload: all checks passed');
process.exit(failed ? 1 : 0);
