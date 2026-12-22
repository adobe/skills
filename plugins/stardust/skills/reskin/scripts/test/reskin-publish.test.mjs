// reskin-publish.mjs against a fake DA source API, admin API and delivery origin, driving the real deploy-batch.mjs:
// a page the publish rule refuses is previewed and never published (HELD, exit 1) while admitted and non-state pages go
// live; a held page live from an earlier run says so and keeps saying so; unreadable inputs exit 2 before any request;
// --no-publish/--force are refused; h1-counts.json is written from the saved source pages; under Figma an unmeasurable
// preview holds the page without evidence, a passing one is recorded and published, a failing one is a repair round.
// Run: node <this file>.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'reskin-publish.mjs');
const proj = mkdtempSync(join(tmpdir(), 'reskin-publish-test-'));
const TOKEN = `tok-${randomBytes(12).toString('hex')}`;
const ORG = 'test-org'; const REPO = 'test-repo'; const BRANCH = 'main';
let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

const requests = [];
const previewed = new Set();
const previewHtml = new Map();
const SRC = `/source/${ORG}/${REPO}`; const PREVIEW = `/preview/${ORG}/${REPO}/${BRANCH}`; const LIVE = `/live/${ORG}/${REPO}/${BRANCH}`;
const server = createServer((req, res) => {
  const url = decodeURIComponent(req.url);
  req.on('data', () => {});
  req.on('end', () => {
    requests.push({ method: req.method, url });
    const reply = (status, text = '', headers = {}) => { res.writeHead(status, headers); res.end(text); };
    if (req.headers.authorization && req.headers.authorization !== `Bearer ${TOKEN}`) return reply(401);
    if (req.method === 'PUT' && url.startsWith(`${SRC}/`)) return reply(201, '{}');
    if (req.method === 'POST' && url.startsWith(`${PREVIEW}/`)) { previewed.add(url.slice(PREVIEW.length)); return reply(200, '{}'); }
    if (req.method === 'POST' && url.startsWith(`${LIVE}/`)) return reply(200, '{}');
    if (req.method === 'GET' && url.endsWith('.plain.html')) return reply(200, '<div><p>delivered</p></div>', { 'content-type': 'text/html' });
    if (req.method === 'GET' && previewHtml.has(url) && previewed.has(url)) return reply(200, previewHtml.get(url), { 'content-type': 'text/html' });
    return reply(404, `unexpected ${req.method} ${url}`);
  });
});
await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
const BASE = `http://127.0.0.1:${server.address().port}`;

const FRAG = {};
const site = (dir, names) => {
  for (const n of names) {
    FRAG[`/${n}`] = `<div><h1>${n}</h1><p>${randomBytes(6).toString('hex')}</p></div>\n`;
    mkdirSync(join(proj, dir), { recursive: true });
    writeFileSync(join(proj, dir, `${n}.html`), FRAG[`/${n}`]);
  }
};
const run = (args) => new Promise((resolve) => {
  const env = { ...process.env, DA_SOURCE_BASE: `${BASE}/source`, AEM_ADMIN_BASE: BASE, DEPLOY_VERIFY_ORIGIN: BASE, DA_TOKEN: TOKEN };
  const p = spawn(process.execPath, [SCRIPT, '--org', ORG, '--repo', REPO, '--branch', BRANCH, '--backoff-ms', '1', ...args], { cwd: proj, env });
  let out = ''; let err = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
  p.on('close', (code) => resolve({ code, out, err }));
});
const since = (from) => requests.slice(from).map((q) => `${q.method} ${q.url}`);
const ledgerOf = (dir) => JSON.parse(readFileSync(join(proj, dir, '.deploy-ledger.json'), 'utf8'));
const write = (file, value) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value)); };

await check('the publish rule: a refused page is previewed, never published (HELD, exit 1); admitted and non-state pages go live; h1-counts.json from the source pages', async () => {
  site('site-r', ['r1', 'r2', 'nav']);
  const sd = join(proj, 'sd-r');
  write(join(sd, 'state.json'), { flow: 'reskin', pages: [{ slug: 'r1', type: 't', status: 'migrated' }, { slug: 'r2', type: 't', status: 'migrated' }] });
  write(join(sd, 'reskin', 'ledger.json'), { pages: { r1: { status: 'gated', migratedStatus: 'gated' }, r2: { migratedStatus: 'failing' } }, handoff: { t: { archetype: 'r1' } } });
  write(join(sd, 'rollout', 'coverage', 'pages.json'), { pages: [{ slug: 'r1', path: '/r1' }, { slug: 'r2', path: '/r2/' }] });
  write(join(sd, 'current', 'pages', 'r1.html'), '<header><h1 class="sr-only">Brand</h1></header><main><h1>R1</h1></main>');
  const from = requests.length;
  const r = await run(['--content', 'site-r', '--dir', 'sd-r']);
  assert.equal(r.code, 1, r.out + r.err);
  const reqs = since(from);
  assert.ok(reqs.includes(`POST ${LIVE}/r1`) && reqs.includes(`POST ${LIVE}/nav`), 'admitted and non-state pages go live');
  assert.ok(reqs.includes(`POST ${PREVIEW}/r2`) && !reqs.includes(`POST ${LIVE}/r2`), 'the held page is previewed, never published');
  assert.match(r.out, /^HELD \/r2 — r2: sibling gate failing$/m);
  assert.match(r.out, /^PUBLISHED 2, HELD 1$/m);
  const l = ledgerOf('site-r'); assert.equal(l['/r2'].status, 'previewed'); assert.equal(l['/r1'].status, 'live');
  // r1's source has a brand <h1> in its header (chrome: EDS delivers the header as a fragment) and one in main
  assert.deepEqual(JSON.parse(readFileSync(join(sd, 'reskin', 'h1-counts.json'), 'utf8')), { r1: 1, r2: 1 });
  // live from an earlier run and held now: the line says so, nothing is unpublished, and the next run still knows
  writeFileSync(join(proj, 'site-r', '.deploy-ledger.json'), JSON.stringify({ ...l, '/r2': { ...l['/r2'], status: 'live' } }));
  for (let i = 0; i < 2; i += 1) {
    const from2 = requests.length;
    const again = await run(['--content', 'site-r', '--dir', 'sd-r']);
    assert.equal(again.code, 1, again.out + again.err);
    assert.match(again.out, /^HELD \/r2 — r2: sibling gate failing — an earlier version is still live on aem\.live; unpublishing it is the owner's decision$/m);
    assert.ok(!since(from2).some((q) => q.startsWith('DELETE') || q === `POST ${LIVE}/r2`), 'holding never publishes or unpublishes');
    assert.equal(ledgerOf('site-r')['/r2'].staleLive, true);
  }
});

await check('--h1-counts-only writes the counts before delivery (no coverage yet) and sends nothing', async () => {
  const sd = join(proj, 'sd-h');
  write(join(sd, 'state.json'), { flow: 'reskin', pages: [{ slug: 'h1', status: 'migrated' }, { slug: 'h2', status: 'migrated' }] });
  write(join(sd, 'current', 'pages', 'h2.html'), '<main><p>no heading</p></main>');
  const from = requests.length;
  const p = spawn(process.execPath, [SCRIPT, '--h1-counts-only', '--dir', 'sd-h'], { cwd: proj });
  const code = await new Promise((r) => { p.on('close', r); });
  assert.equal(code, 0);
  assert.deepEqual(JSON.parse(readFileSync(join(sd, 'reskin', 'h1-counts.json'), 'utf8')), { h1: 1, h2: 0 });
  assert.equal(requests.length, from);
});

await check('a sibling recorded by the ledger with a failing parity gate is held, never published', async () => {
  site('site-p', ['p1']);
  const sd = join(proj, 'sd-p');
  write(join(sd, 'state.json'), { flow: 'reskin', pages: [{ slug: 'p1', type: 't', status: 'migrated' }] });
  write(join(sd, 'rollout', 'coverage', 'pages.json'), { pages: [{ slug: 'p1', path: '/p1' }] });
  write(join(sd, 'reskin', 'ledger.json'), { pages: { p1: { status: 'gated' } }, handoff: { t: { archetype: 'p1' } } });
  for (const [f, v] of [['dom-equality', 'PASS'], ['slot-coverage', 'PASS'], ['donor-probe', 'PASS'], ['page-sanity', 'PASS'], ['parity-gate', 'FAIL']]) write(join(sd, 'reskin', 'gates', 'p1', 'migrated', `${f}.md`), `# ${f}\n\n**Overall: ${v}**\n`);
  const rec = spawnSync(process.execPath, [join(dirname(SCRIPT), 'reskin-ledger.mjs'), 'record', 'p1', '--stage', 'migrated', '--dir', 'sd-p'], { cwd: proj, encoding: 'utf8' });
  assert.equal(rec.status, 0, rec.stderr);
  const from = requests.length;
  const r = await run(['--content', 'site-p', '--dir', 'sd-p']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.ok(!since(from).includes(`POST ${LIVE}/p1`), 'never published');
  assert.match(r.out, /^HELD \/p1 — p1: sibling gate failing$/m);
});

await check('a state page missing from coverage is still held by its file name', async () => {
  site('site-u', ['u1']);
  const sd = join(proj, 'sd-u');
  write(join(sd, 'state.json'), { flow: 'reskin', pages: [{ slug: 'u1', status: 'migrated' }] });
  write(join(sd, 'reskin', 'ledger.json'), { pages: {} });
  write(join(sd, 'rollout', 'coverage', 'pages.json'), { pages: [] });
  const from = requests.length;
  const r = await run(['--content', 'site-u', '--dir', 'sd-u']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^HELD \/u1 — u1: no sibling gate recorded/m);
  assert.ok(!since(from).includes(`POST ${LIVE}/u1`));
});

await check('fails closed: unreadable state.json, a flow that is not reskin, no coverage, an unreadable ledger, or --no-publish/--force exit 2 before any request', async () => {
  site('site-rc', ['x1']);
  const sd = join(proj, 'sd-rc');
  const expect2 = async (args, re) => { const from = requests.length; const r = await run(args); assert.equal(r.code, 2, r.out + r.err); assert.match(r.err, re); assert.deepEqual(since(from), []); };
  const base = ['--content', 'site-rc', '--dir', 'sd-rc'];
  write(join(sd, 'state.json'), '{nope');
  await expect2(base, /state\.json is unreadable/);
  write(join(sd, 'state.json'), { flow: 'replica', pages: [] });
  await expect2(base, /not "reskin"/);
  write(join(sd, 'state.json'), { flow: 'reskin', pages: [{ slug: 'x1', status: 'migrated' }] });
  await expect2(base, /coverage\/pages\.json is missing/);
  write(join(sd, 'rollout', 'coverage', 'pages.json'), { pages: [{ slug: 'x1', path: '/x1' }] });
  write(join(sd, 'reskin', 'ledger.json'), '{nope');
  await expect2(base, /ledger\.json is unreadable/);
  await expect2([...base, '--no-publish'], /--no-publish is deploy-batch's own/);
  await expect2([...base, '--force'], /--force is deploy-batch's own/);
  write(join(sd, 'state.json'), { flow: 'reskin', designSource: { url: 'figma:redacted' }, pages: [{ slug: 'x1', status: 'migrated' }, { slug: 'x2', status: 'migrated' }] });
  write(join(sd, 'reskin', 'ledger.json'), { pages: {} });
  await expect2(base, /no delivery path for x2/);
});

function figmaReskin(slug) {
  const content = `site-${slug}`; const stardust = `sd-${slug}`;
  site(content, [slug]);
  const sd = join(proj, stardust);
  const figma = { regime: 'local', figmaVersion: 'pinned', coverageExcused: 0, join: 'PASS', geometry: 'PASS 2/2', ramp: 'PASS 12/12' };
  const deployed = { regime: 'preview', codeStamp: createHash('sha256').digest('hex').slice(0, 16), content: 'PASS', tokens: 'PASS', sanity: { verdict: 'PASS' }, parity: 'PASS', inherited: 'PASS', figma: { ...figma, regime: 'preview' } };
  write(join(sd, 'state.json'), { flow: 'reskin', designSource: { url: 'figma:redacted' }, pages: [{ slug, type: 't', status: 'migrated' }] });
  write(join(sd, 'reskin', 'ledger.json'), { pages: { [slug]: { status: 'gated', migratedStatus: 'gated', migratedGates: { content: 'PASS' }, gates: { figma, deployed } } }, handoff: { t: { archetype: slug } } });
  write(join(sd, 'rollout', 'coverage', 'pages.json'), { pages: [{ slug, path: `/${slug}` }] });
  return { sd, args: ['--content', content, '--dir', stardust], stamp: deployed.codeStamp, ledger: () => JSON.parse(readFileSync(join(sd, 'reskin', 'ledger.json'), 'utf8')).pages[slug] };
}
const previewPage = (slug, extra = '') => previewHtml.set(`/${slug}`, `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><body class="appear"><main><div class="section" data-section-status="loaded">${FRAG[`/${slug}`]}${extra}</div></main></body>`);

await check('Figma: a gated page whose preview cannot be measured is held before the live request, with no evidence recorded', async () => {
  const fx = figmaReskin('rf1');
  const from = requests.length;
  const r = await run(fx.args);
  assert.equal(r.code, 1, r.out + r.err);
  const reqs = since(from);
  assert.ok(reqs.includes(`POST ${PREVIEW}/rf1`) && !reqs.includes(`POST ${LIVE}/rf1`));
  assert.match(r.out, /^HELD \/rf1 — rf1: preview sanity/m);
  assert.equal(fx.ledger().migratedPreview, undefined);
});

let playwright = true;
try { await import('playwright'); } catch { playwright = false; }
if (playwright) await check('Figma: a passing preview is recorded and goes live; the archetype\'s sanity evidence is untouched', async () => {
  const { sd, args, stamp, ledger } = figmaReskin('rf2');
  const deployed = join(sd, '.work', 'reskin', 'gates', 'rf2', 'deployed');
  const original = '{"verdict":"PASS","archetype":true}\n';
  write(join(deployed, 'sanity.json'), original);
  previewPage('rf2');
  const from = requests.length;
  const r = await run(args);
  assert.equal(r.code, 0, r.out + r.err);
  const seen = since(from);
  assert.ok(seen.indexOf(`POST ${PREVIEW}/rf2`) < seen.indexOf('GET /rf2'));
  assert.ok(seen.lastIndexOf('GET /rf2') < seen.indexOf(`POST ${LIVE}/rf2`));
  assert.equal(readFileSync(join(deployed, 'sanity.json'), 'utf8'), original);
  assert.equal(JSON.parse(readFileSync(join(deployed, 'publish', 'sanity.json'), 'utf8')).verdict, 'PASS');
  const own = ledger();
  assert.equal(own.migratedPreview.verdict, 'PASS'); assert.equal(own.migratedPreview.codeStamp, stamp); assert.equal(own.migratedStatus, 'gated');
});

if (playwright) await check('Figma: a failing preview is a repair round and holds the page; the same upload again does not spend another round', async () => {
  const { args, ledger } = figmaReskin('rf3');
  previewPage('rf3', '<div style="width:3000px;height:4px"></div>');
  const from = requests.length;
  let r = await run(args);
  assert.equal(r.code, 1, r.out + r.err);
  assert.ok(!since(from).includes(`POST ${LIVE}/rf3`));
  assert.match(r.out, /^HELD \/rf3 — rf3: preview sanity .*overflow/m);
  let own = ledger();
  assert.equal(own.migratedPreview.verdict, 'FAIL'); assert.equal(own.migratedStatus, 'failing');
  assert.deepEqual(own.migratedRounds.map((x) => x.verdict), ['FAIL']);
  r = await run(args);
  assert.equal(r.code, 1, r.out + r.err);
  own = ledger();
  assert.deepEqual(own.migratedRounds.map((x) => x.verdict), ['FAIL'], 'the same upload replaces its round');
});

server.close();
rmSync(proj, { recursive: true, force: true });
if (!playwright) console.log('- playwright not installed: the measured-preview checks were skipped');
if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nall passed');
