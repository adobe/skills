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
import { byOwner, causeOf, isOld, judgeOutside, mayDiffer, measuringInCode } from '../outside.mjs';
import { ownerPart, roundOf } from '../dynamics-check.mjs';

process.env.STARDUST_DIRECT = '1'; // own-job.mjs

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
check('an answer a cache may keep, with a permission that may not be the same for everyone, depends on the place', () => {
  const kept = { 'cache-control': 'max-age=31536000,public,immutable' }; const every = { 'access-control-allow-origin': '*' };
  assert.match(mayDiffer({ ...every, ...kept, Server: 'AmazonS3', Vary: 'Accept-Encoding' }), /AmazonS3 gives the permission only/); assert.match(mayDiffer({ ...every, age: '0', vary: 'Accept-Encoding, Origin' }), /Vary: Origin/);
  assert.match(mayDiffer({ 'Access-Control-Allow-Origin': 'https://new.test', 'x-cache': 'Miss from cdn' }), /allows only https:\/\/new\.test/);
  for (const h of [{ ...every, ...kept }, { ...every, ...kept, vary: 'Accept-Encoding, X-Original' }, { ...every, server: 'AmazonS3', vary: 'Origin' }, { ...every, server: 'AmazonS3', 'cache-control': 'private, max-age=60', age: '3' }, { ...kept, server: 'AmazonS3' }, { ...every, vary: 'Origin', 'cf-cache-status': 'DYNAMIC' }, {}]) assert.equal(mayDiffer(h), null, JSON.stringify(h));
});
check('without a try on the published host nothing passes; a form\'s service is said not to be tried', () => {
  const f = { id: 'm', feature: 'map', outside: [{ host: 'a.test', kind: 'data', owner: 'allow it' }] }; const x = { host: 'a.test', address: 'https://a.test/x', type: 'Fetch', page: '/', state: 'ok', feature: 'm', where: 'preview', round: 1 };
  assert.match(judgeOutside({ seen: [x], features: [f], tried: ['preview 1'] })[0].detail, /not tried on the published host/);
  assert.match(judgeOutside({ seen: [{ ...x, made: true }], features: [f], tried: ['preview 1'] })[0].detail, /The service was not tried/);
  assert.equal(judgeOutside({ seen: [{ ...x, host: 'eu.tags.test' }], features: [], known: ['tags.test'], tried: [] }).length, 0, 'the martech contract names it');
});
check('a named host that only measures: asked for, it passes, no request left; built and not asked for on a test address too; neither, it fails', () => {
  const f = { id: 't', feature: 'analytics', outside: [{ host: 'www.googletagmanager.com', kind: 'embedded', owner: 'nothing' }, { host: 'www.google-analytics.com', kind: 'data', owner: 'nothing' }] }; const measuring = f.outside.map((o) => o.host);
  const x = { host: measuring[0], address: 'https://www.googletagmanager.com/gtm.js', type: 'Script', page: '/a', state: 'ok', where: 'preview', round: 1 }; const judge = (seen, files, contract) => judgeOutside({ seen, features: [f], measuring, inCode: measuringInCode(files, contract), tried: ['preview 1'] });
  const gtm = { 'scripts/consented.js': "if (location.hostname === 'www.example.org') load(`https://www.googletagmanager.com/gtm.js?id=${ID}`);" };
  const asked = judge([x], gtm); assert.ok(asked.every((r) => r.pass)); assert.match(asked[0].detail, /asked for on \/a, and no request left this browser/);
  const built = judge([], gtm); assert.ok(built.every((r) => r.pass)); assert.match(built[0].detail, /it stands in scripts\/consented\.js, and no page asks .* waits for the customer's own domain/); assert.match(built[1].detail, /comes with the tag container in scripts\/consented\.js/);
  assert.match(judge([], { 'scripts/x.js': "const ID = 'GTM-ABC1234';" })[0].detail, /its container id stands in scripts\/x\.js/); assert.ok(judge([], {}, ['googletagmanager.com'])[0].pass, 'the martech contract');
  for (const files of [{}, { 'scripts/x.js': '// https://www.googletagmanager.com/gtm.js was on the source\n/* GTM-ABC1234 */ const a = 1;' }]) { const none = judge([], files); assert.ok(none.every((r) => !r.pass), JSON.stringify(none)); assert.match(none[0].detail, /named, but neither a page nor the code asks for it/); }
  assert.equal(judgeOutside({ seen: [x], features: [], measuring, tried: [] })[0].type, 'not-named');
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
const good = await host((q, r) => (q.url === '/w.js' ? send(r, 'text/javascript', 'window.w = 1') : send(r, 'application/json', '[1]', { headers: { ...all.headers, 'cache-control': 'public, max-age=600' } })));
const film = await host((q, r) => send(r, 'text/html', '<p>film</p>'), 'localhost'); let n = 0;
const shy = await host((q, r) => { n += 1; send(r, 'application/json', '[1]', n % 2 ? {} : all); }); const shut = await host((q, r) => send(r, 'text/html', 'x', { headers: { 'x-frame-options': 'DENY' } }), 'localhost');
const gone = await host((q, r) => send(r, 'application/json', '{}', { status: 404, ...all })); const barred = await host((q, r) => send(r, 'application/json', '[1]', all)); const typo = await host((q, r) => send(r, 'application/json', '[1]')); const stray = await host((q, r) => send(r, 'text/javascript', 'window.s = 1'));
const list = JSON.stringify([{ title: 'One', path: '/one' }]); // as a cache does: one copy per compression, and the browser's has no leave for us
const packed = await host((q, r) => send(r, 'application/json', list, /\bbr\b/.test(q.headers['accept-encoding'] || '') ? {} : all)); const only = await host((q, r) => send(r, 'application/json', list, { headers: { 'access-control-allow-origin': old } }));
// a file store behind a cache: its permission is for the one who asks with an origin. Its widget lists the data, or says what the browser said
const store = await host((q, r) => { const h = { server: 'AmazonS3', 'cache-control': 'public, max-age=600', ...(q.headers.origin ? all.headers : {}) }; if (q.url === '/w.js') send(r, 'text/javascript', "fetch(new URL('/list', document.currentScript.src)).then((x) => x.json()).then((l) => { document.querySelector('.f').innerHTML = `<ul><li>${l.length} places</li></ul>`; }).catch((e) => { document.querySelector('.f').textContent = e.message; });", { headers: h }); else send(r, 'application/json', '[1]', { headers: h }); });
const echo = await host((q, r) => send(r, 'application/json', '[1]', { headers: { age: '5', ...(q.headers.origin && { 'access-control-allow-origin': q.headers.origin }) } }));
const finder = (then = '') => `<main><div class="f"></div></main><script src="${store}/w.js"></script><script>${then}</script>`;
const listed = (u) => `<ul></ul><script>fetch('${u}/list').then((x) => x.json()).then((l) => { document.querySelector('ul').innerHTML = l.map((e) => '<li>' + e.title + '</li>').join(''); }).catch(() => {});</script>`;
const get = (u, then = '') => `fetch('${u}').then((x) => x.json()).then(() => { ${then} }).catch(() => {});`;
const button = '<button>open</button><p class="w">closed</p>'; const works = "document.querySelector('button').onclick = () => { document.querySelector('.w').textContent = 'open'; };";
const pages = {
  '/good': `${button}<script src="${good}/w.js"></script><iframe src="${film}/film"></iframe><img src="${cdn}/x.gif"><script>${works}${get(`${good}/list`)}</script>`,
  '/shy': `${button}<iframe src="${shut}/frame"></iframe><script>${get(`${shy}/places`, works)}</script>`,
  '/bad': `<meta http-equiv="content-security-policy" content="connect-src 'self' ${gone} ${typo}">${button}<script>${works}${get(`${gone}/x`)}${get(`${barred}/x`)}${get(`${typo}/x`)}</script>`,
  '/place': `${button}${finder(`${works} setTimeout(() => { if (!document.querySelector('.f li')) document.querySelector('.f').innerHTML = '<a href="${store}/">Open the finder</a>'; }, 800);`)}`, '/bare': `${button}${finder(works)}`, '/echo': `${button}<script>${works}${get(`${echo}/x`)}</script>`,
  '/packed': listed(packed), '/only': listed(only), '/unused': get(`${only}/list`).replace(/^/, '<script>').concat('</script>'),
  '/': `<a href="${old}/page">old page</a><div style="height:3000px"></div><picture><source media="(max-width: 400px)" srcset="${old}/small.gif 1x"><img src="/x.gif" loading="lazy"></picture><script src="${stray}/s.js"></script>`,
};
let counted = 0; const telemetry = "<script>if (window.SAMPLE_PAGEVIEWS_AT_RATE !== 'off') new Image().src = '/counted.gif';</script>"; // as aem.js decides whether it counts this page view
const ours = (q, r) => { if (q.url === '/counted.gif') counted += 1; if (pages[q.url]) send(r, 'text/html', `<!doctype html><title>x</title>${telemetry}${pages[q.url]}`); else send(r, 'image/gif', gif); }; const preview = await host(ours); const live = await host(ours);
const at = (u) => new URL(u).host; const use = (path) => [{ type: 'click-changes', path, trigger: 'button', watch: '.w' }]; const self = { source: 'nobody', here: 'nobody' };
const feature = (id, out) => ({ id, feature: id, class: 'M', status: 'done', updates: self, checks: use(`/${id}`), outside: out.map(([u, kind]) => ({ host: at(u), kind, page: null, noPage: 'looked at its pages', owner: `allow the new address at ${id}` })) });
const entry = (id, u) => ({ ...feature(id, [[u, 'data']]), updates: { source: `${u}/list`, here: `${u}/list` }, checks: [{ type: 'new-entry', path: `/${id}`, index: `${u}/list`, rows: '' }] });
const cwd = mkdtempSync(join(tmpdir(), 'outside-')); mkdirSync(join(cwd, 'stardust/dynamics'), { recursive: true }); mkdirSync(join(cwd, 'stardust/current/pages'), { recursive: true });
writeFileSync(join(cwd, 'stardust/state.json'), JSON.stringify({ site: { originUrl: `${old}/` }, pages: Object.keys(pages).map((p) => ({ slug: p.slice(1) || 'index', url: old + p })) }));
writeFileSync(join(cwd, 'stardust/current/pages/shy.json'), JSON.stringify({ dynamic: { endpoints: [{ host: at(shy), path: '/places', status: 200 }] } })); writeFileSync(join(cwd, 'stardust/current/pages/packed.json'), JSON.stringify({ dynamic: { endpoints: [{ host: at(packed), path: '/list', status: 200 }] } })); writeFileSync(join(cwd, 'stardust/current/pages/shy.html'), `<iframe src="${shut}/frame"></iframe>`);
writeFileSync(join(cwd, 'stardust/dynamics/parity.json'), JSON.stringify({ features: [feature('good', [[good, 'embedded'], [film, 'embedded']]), feature('place', [[store, 'embedded']]), feature('echo', [[echo, 'data']]), feature('shy', [[shy, 'data'], [shut, 'embedded']]), feature('bad', [[gone, 'data'], [barred, 'data'], [typo, 'data']]), entry('packed', packed), entry('only', only), entry('unused', only)] }));
for (const [w, own] of [[360, '105'], [1440, '142']]) { const d = join(cwd, `stardust/replica/gates/all-${w}/good`); mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'live-snapshot.json'), JSON.stringify({ own })); }
const run = (parity) => new Promise((ok) => { const p = spawn(process.execPath, [fileURLToPath(new URL('../dynamics-check.mjs', import.meta.url)), '--origin', preview, '--live', live, '--require-operated', ...(parity ? ['--parity', parity] : [])], { cwd }); let err = ''; p.stderr.on('data', (d) => { err += d; }); p.on('close', (code) => ok({ code, err })); });
const out = await run(); const { results } = JSON.parse(readFileSync(join(cwd, 'stardust/qa/dynamics-report.json'), 'utf8')); const md = readFileSync(join(cwd, 'stardust/qa/dynamics-report.md'), 'utf8');
const row = (u) => results.find((x) => x.type === 'outside' && x.host === at(u)) || { detail: `no row\n${out.err}` };
check('no load of our page is counted as a visit', () => assert.equal(counted, 0));
check('a service and a frame that answer pass, in all four rounds', () => { for (const u of [good, film]) { assert.equal(row(u).pass, true, row(u).detail); assert.match(row(u).detail, /4 rounds: preview 1, preview 2, live 1, live 2/); } });
check('an answer that depends on the place passes, says so, and stands before what simply works', () => {
  for (const [u, why] of [[store, /AmazonS3 gives the permission only/], [echo, /allows only http/]]) { assert.equal(row(u).pass, true, row(u).detail); assert.match(row(u).detail, /every request answered .* but it depends on the place: some visitors may see it empty/); assert.match(row(u).detail, why); }
  assert.doesNotMatch(row(store).detail, /w\.js/, 'a script that needs no permission'); assert.doesNotMatch(row(good).detail, /depends/);
  assert.match(md, /- \*\*place\*\*: .*NOT CERTAIN for every visitor until this is allowed: allow the new address at place/); assert.ok(md.indexOf('- **shy**') < md.indexOf('- **place**') && md.indexOf('- **place**') < md.indexOf('- **good**: embedded'), md.slice(0, 1500));
});
check('a widget whose data is refused: the link to its service is found, a missing one is listed as ours', () => {
  const l = results.filter((x) => x.type === 'link-without-data'); const of = (id) => l.find((x) => x.id === id) || { detail: 'no row' }; assert.equal(l.length, 2, JSON.stringify(l));
  assert.match(of('place').detail, /shows a link to it: "Open the finder"/); assert.ok(!of('place').repair); assert.match(of('good').detail, /\/good shows no link to it within 12 s/); assert.equal(of('good').repair, true);
  assert.match(md, /## Ours to repair, still open\n\n- \*\*good\*\*/); assert.doesNotMatch(md, /still open\n\n(- .*\n)*- \*\*place/);
});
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
pages['/'] = '<p>x</p>'; pages['/bad'] = button; pages['/only'] = button; pages['/unused'] = button; pages['/echo'] = button; writeFileSync(join(cwd, 'only.json'), JSON.stringify({ fixed: [{ value: '105', on: '/good', source: 'its API' }], features: [feature('shy', [[shy, 'data'], [shut, 'embedded']]), feature('bare', [[store, 'embedded']]), entry('packed', packed)] })); pages['/good'] = '<p>x</p>'; const two = await run('only.json');
check('a service without a public page of what it refuses is named for the owner', () => { const l = results.filter((x) => x.type === 'service-link'); assert.ok(l.length >= 3 && l.every((x) => x.pass && /has no public page of this content, says the run/.test(x.detail)), JSON.stringify(l)); });
check('what only the owner can allow does not keep the run from ending', () => { assert.equal(two.code, 0, two.err); assert.match(two.err, /wait for the owner/); assert.match(two.err, /REPAIR bare/, 'a missing link is listed, it fails nothing'); });
assert.deepEqual(ownerPart([]), []);
for (const s of servers) { s.closeAllConnections(); s.close(); } rmSync(cwd, { recursive: true, force: true }); console.log(failed ? `\noutside: ${failed} check(s) failed` : '\noutside: all checks passed'); process.exit(failed ? 1 : 0);
