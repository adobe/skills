#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/**
 * What our pages load from other hosts (dynamics-check --require-operated). Pure: whose fault a failed request is. Then the real command in a real
 * browser: a feature that answers, one whose service refuses our address now and then, one with faults of our own, and a page nobody has a feature
 * for that loads from the source's address.   node test/outside.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { byOwner, causeOf, isOld, judgeOutside } from '../outside.mjs';
import { ownerPart, roundOf } from '../dynamics-check.mjs';

let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 1200)}`); } };

check('the source with and without www is the old address, its other subdomains are not', () => { assert.ok(isOld('example.org', 'www.example.org')); assert.ok(!isOld('api.example.org', 'www.example.org')); assert.ok(!isOld('', '')); });
check('whose fault: our rules, 404 and no answer are ours; a refusal is the service\'s', () => {
  const of = (x) => causeOf(x).state;
  for (const x of [{ blocked: 'csp' }, { status: 404, cors: 'MissingAllowOriginHeader' }, { status: 503 }, { error: 'net::ERR_NAME_NOT_RESOLVED' }, { cors: 'HeaderDisallowedByPreflightResponse' }]) assert.equal(of(x), 'failed', JSON.stringify(x));
  for (const x of [{ status: 403 }, { status: 200, cors: 'MissingAllowOriginHeader' }, { cors: 'PreflightAllowOriginMismatch' }, { error: 'net::ERR_BLOCKED_BY_RESPONSE' }]) assert.equal(of(x), 'refused', JSON.stringify(x));
});
check('a refusal goes to the owner only when it is certain', () => {
  const at = { source: 'www.example.org', uses: (a) => a.endsWith('/known') }; const cors = { state: 'refused', why: 'does not allow our address (CORS)' };
  assert.ok(byOwner({ ...cors, address: 'https://api.example.org/known' }, 'data', at)); assert.ok(!byOwner({ ...cors, address: 'https://api.example.org/typo' }, 'data', at));
  assert.ok(byOwner({ ...cors, address: 'https://api.example.org/typo', allows: 'https://example.org' }, 'data', at));
  const key = { state: 'refused', why: 'answers 403', address: 'https://api.example.org/known' }; assert.ok(!byOwner(key, 'data', at), 'a key we do not send'); assert.ok(byOwner(key, 'embedded', at));
});
check('without a try on the published host nothing passes; a form\'s service is said not to be tried', () => {
  const f = { id: 'm', feature: 'map', outside: [{ host: 'a.test', kind: 'data', owner: 'allow it' }] }; const x = { host: 'a.test', address: 'https://a.test/x', type: 'Fetch', page: '/', state: 'ok', feature: 'm', where: 'preview', round: 1 };
  assert.match(judgeOutside({ seen: [x], features: [f], tried: ['preview 1'] })[0].detail, /not tried on the published host/);
  assert.match(judgeOutside({ seen: [{ ...x, made: true }], features: [f], tried: ['preview 1'] })[0].detail, /The service was not tried/);
  assert.equal(judgeOutside({ seen: [{ ...x, host: 'eu.tags.test' }], features: [], known: ['tags.test'], tried: [] }).length, 0, 'the martech contract names it');
});
check('one more round: the checks that use it, no form and no made-up entry; a page without one is loaded', () => {
  assert.deepEqual(roundOf({ id: 'm', checks: [{ type: 'dom-count', path: '/a' }, { type: 'click-changes', path: '/a' }, { type: 'new-entry', path: '/b' }, { type: 'form-flow', path: '/a' }] }).checks, [{ type: 'click-changes', path: '/a' }, { type: 'load', path: '/b' }]);
  assert.deepEqual(roundOf({ id: 'm' }, '/c').checks, [{ type: 'load', path: '/c' }]);
});

try { createRequire(import.meta.url).resolve('playwright/package.json'); } catch { console.log('skip  the command (playwright not importable from the scripts dir)'); process.exit(failed ? 1 : 0); }
const servers = []; const host = (answer, name = '127.0.0.1') => new Promise((ok) => { const s = createServer(answer); servers.push(s); s.listen(0, () => ok(`http://${name}:${s.address().port}`)); });
const send = (r, type, body, more = {}) => { r.writeHead(more.status || 200, { 'content-type': type, ...more.headers }); r.end(body); }; const all = { headers: { 'access-control-allow-origin': '*' } };
const gif = Buffer.from('R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==', 'base64');
const old = await host((q, r) => send(r, 'image/gif', gif)); const cdn = await host((q, r) => send(r, 'image/gif', gif));
const good = await host((q, r) => (q.url === '/w.js' ? send(r, 'text/javascript', 'window.w = 1') : send(r, 'application/json', '[1]', all)));
const film = await host((q, r) => send(r, 'text/html', '<p>film</p>'), 'localhost'); let n = 0;
const shy = await host((q, r) => { n += 1; send(r, 'application/json', '[1]', n % 2 ? {} : all); }); const shut = await host((q, r) => send(r, 'text/html', 'x', { headers: { 'x-frame-options': 'DENY' } }), 'localhost');
const gone = await host((q, r) => send(r, 'application/json', '{}', { status: 404, ...all })); const barred = await host((q, r) => send(r, 'application/json', '[1]', all)); const typo = await host((q, r) => send(r, 'application/json', '[1]')); const stray = await host((q, r) => send(r, 'text/javascript', 'window.s = 1'));
const list = JSON.stringify([{ title: 'One', path: '/one' }]); // as a cache does: one copy per compression, and the browser's has no leave for us
const packed = await host((q, r) => send(r, 'application/json', list, /\bbr\b/.test(q.headers['accept-encoding'] || '') ? {} : all)); const only = await host((q, r) => send(r, 'application/json', list, { headers: { 'access-control-allow-origin': old } }));
const listed = (u) => `<ul></ul><script>fetch('${u}/list').then((x) => x.json()).then((l) => { document.querySelector('ul').innerHTML = l.map((e) => '<li>' + e.title + '</li>').join(''); }).catch(() => {});</script>`;
const get = (u, then = '') => `fetch('${u}').then((x) => x.json()).then(() => { ${then} }).catch(() => {});`;
const button = '<button>open</button><p class="w">closed</p>'; const works = "document.querySelector('button').onclick = () => { document.querySelector('.w').textContent = 'open'; };";
const pages = {
  '/good': `${button}<script src="${good}/w.js"></script><iframe src="${film}/film"></iframe><img src="${cdn}/x.gif"><script>${works}${get(`${good}/list`)}</script>`,
  '/shy': `${button}<iframe src="${shut}/frame"></iframe><script>${get(`${shy}/places`, works)}</script>`,
  '/bad': `<meta http-equiv="content-security-policy" content="connect-src 'self' ${gone} ${typo}">${button}<script>${works}${get(`${gone}/x`)}${get(`${barred}/x`)}${get(`${typo}/x`)}</script>`,
  '/packed': listed(packed), '/only': listed(only), '/unused': get(`${only}/list`).replace(/^/, '<script>').concat('</script>'),
  '/': `<a href="${old}/page">old page</a><div style="height:3000px"></div><picture><source media="(max-width: 400px)" srcset="${old}/small.gif 1x"><img src="/x.gif" loading="lazy"></picture><script src="${stray}/s.js"></script>`,
};
const ours = (q, r) => (pages[q.url] ? send(r, 'text/html', `<!doctype html><title>x</title>${pages[q.url]}`) : send(r, 'image/gif', gif)); const preview = await host(ours); const live = await host(ours);
const at = (u) => new URL(u).host; const use = (path) => [{ type: 'click-changes', path, trigger: 'button', watch: '.w' }]; const self = { source: 'nobody', here: 'nobody' };
const feature = (id, out) => ({ id, feature: id, class: 'M', status: 'done', updates: self, checks: use(`/${id}`), outside: out.map(([u, kind]) => ({ host: at(u), kind, owner: `allow the new address at ${id}` })) });
const entry = (id, u) => ({ ...feature(id, [[u, 'data']]), updates: { source: `${u}/list`, here: `${u}/list` }, checks: [{ type: 'new-entry', path: `/${id}`, index: `${u}/list`, rows: '' }] });
const cwd = mkdtempSync(join(tmpdir(), 'outside-')); mkdirSync(join(cwd, 'stardust/dynamics'), { recursive: true }); mkdirSync(join(cwd, 'stardust/current/pages'), { recursive: true });
writeFileSync(join(cwd, 'stardust/state.json'), JSON.stringify({ site: { originUrl: `${old}/` }, pages: Object.keys(pages).map((p) => ({ slug: p.slice(1) || 'index', url: old + p })) }));
writeFileSync(join(cwd, 'stardust/current/pages/shy.json'), JSON.stringify({ dynamic: { endpoints: [{ host: at(shy), path: '/places', status: 200 }] } })); writeFileSync(join(cwd, 'stardust/current/pages/packed.json'), JSON.stringify({ dynamic: { endpoints: [{ host: at(packed), path: '/list', status: 200 }] } })); writeFileSync(join(cwd, 'stardust/current/pages/shy.html'), `<iframe src="${shut}/frame"></iframe>`);
writeFileSync(join(cwd, 'stardust/dynamics/parity.json'), JSON.stringify({ features: [feature('good', [[good, 'embedded'], [film, 'embedded']]), feature('shy', [[shy, 'data'], [shut, 'embedded']]), feature('bad', [[gone, 'data'], [barred, 'data'], [typo, 'data']]), entry('packed', packed), entry('only', only), entry('unused', only)] }));
for (const [w, own] of [[360, '105'], [1440, '142']]) { const d = join(cwd, `stardust/replica/gates/all-${w}/good`); mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'live-snapshot.json'), JSON.stringify({ own })); }
const run = (parity) => new Promise((ok) => { const p = spawn(process.execPath, [fileURLToPath(new URL('../dynamics-check.mjs', import.meta.url)), '--origin', preview, '--live', live, '--require-operated', ...(parity ? ['--parity', parity] : [])], { cwd }); let err = ''; p.stderr.on('data', (d) => { err += d; }); p.on('close', (code) => ok({ code, err })); });
const out = await run(); const { results } = JSON.parse(readFileSync(join(cwd, 'stardust/qa/dynamics-report.json'), 'utf8')); const md = readFileSync(join(cwd, 'stardust/qa/dynamics-report.md'), 'utf8');
const row = (u) => results.find((x) => x.type === 'outside' && x.host === at(u)) || { detail: `no row\n${out.err}` };
check('a service and a frame that answer pass, in all four rounds', () => { for (const u of [good, film]) { assert.equal(row(u).pass, true, row(u).detail); assert.match(row(u).detail, /4 rounds: preview 1, preview 2, live 1, live 2/); } });
check('a service that refuses our address now and then, and a frame that may not be embedded: the owner\'s, not done', () => { for (const u of [shy, shut]) { assert.equal(row(u).pass, false, row(u).detail); assert.equal(row(u).owner, true, row(u).detail); assert.match(row(u).detail, /does not load from the new address/); } });
check('a new entry shown through an answer made here is no proof: the service refuses the page itself, the owner\'s', () => {
  const e = (id) => results.find((x) => x.id === id && x.type === 'new-entry');
  for (const [id, u] of [['packed', packed], ['only', only]]) { assert.equal(e(id).pass, false, e(id).detail); assert.equal(e(id).owner, true, e(id).detail); assert.match(e(id).detail, /does not give our page \/list .*only when this check answers itself/); assert.equal(row(u).owner, true, row(u).detail); assert.match(row(u).detail, /refused in 4 of 4 rounds/); }
  assert.ok(!e('unused').pass && !e('unused').owner, 'the page does not show the entry even then: ours');
});
check('our own faults fail: 404, our security rules, a refusal that can be our mistake', () => { assert.match(row(gone).detail, /answers 404/); assert.match(row(barred).detail, /our own security rules/); assert.match(row(typo).detail, /can be our mistake/); for (const u of [gone, barred, typo]) assert.ok(!row(u).pass && !row(u).owner, row(u).detail); });
check('a host no feature names fails with its name; a picture of a third party does not', () => { const l = results.filter((x) => x.type === 'not-named').map((x) => x.detail); assert.equal(l.length, 1, l.join('\n')); assert.ok(l[0].startsWith(`${at(stray)} is loaded on /`)); });
check('the source\'s address fails, also in a picture for another width; a link to it does not', () => { const l = results.filter((x) => x.type === 'old-address'); assert.equal(l.length, 1); assert.match(l[0].detail, /small\.gif on \//); assert.doesNotMatch(l[0].detail, /old page|\/page/); });
check('a number the frozen looks differ in is asked for on its page', () => { const l = results.filter((x) => x.type === 'changing-number'); assert.equal(l.length, 1); assert.match(l[0].detail, /^\/good: the live page changes "105" \/ "142"/); assert.equal(l[0].pass, false); assert.match(results.find((x) => x.type === 'looks-compared').detail, /^1 page\(s\) with two or more frozen looks, 1 with/); });
check('the report starts with the owner\'s part, the refused ones first; the run fails for our own faults', () => { assert.match(md, /## For the owner\n\n- \*\*shy\*\*.*NOT DONE until this is allowed: allow the new address at shy/); assert.ok(md.indexOf('## For the owner') < md.indexOf('| feature |')); assert.equal(out.code, 1); });
pages['/'] = '<p>x</p>'; pages['/bad'] = button; pages['/only'] = button; pages['/unused'] = button; writeFileSync(join(cwd, 'only.json'), JSON.stringify({ fixed: [{ value: '105', on: '/good', source: 'its API' }], features: [feature('shy', [[shy, 'data'], [shut, 'embedded']]), entry('packed', packed)] })); pages['/good'] = '<p>x</p>'; const two = await run('only.json');
check('what only the owner can allow does not keep the run from ending', () => { assert.equal(two.code, 0, two.err); assert.match(two.err, /wait for the owner/); });
assert.deepEqual(ownerPart([]), []);
for (const s of servers) { s.closeAllConnections(); s.close(); } rmSync(cwd, { recursive: true, force: true }); console.log(failed ? `\noutside: ${failed} check(s) failed` : '\noutside: all checks passed'); process.exit(failed ? 1 : 0);
