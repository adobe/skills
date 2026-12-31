#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/** What the live pages ask of a service, and what the feature list does not name: made-up captures, files only.   node test/services.test.mjs */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { silentConsent, domainOf, serviceLines, servicesOf, unnamed, writeServices } from '../services.mjs';

let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${String(e.message).slice(0, 1200)}`); } };
const data = (host, path, more = {}) => ({ method: 'GET', host, path, query: [], contentType: 'application/json', status: 200, ...more }); const form = (action, fieldNames, more = {}) => ({ action, hasAction: true, method: 'post', fieldNames, search: false, ...more });
const page = (slug, { endpoints = [], scripts = [], forms = [], html = '' } = {}) => ({ slug, url: `https://www.site.test/${slug}`, html, dynamic: { endpoints, thirdPartyScriptHosts: scripts.map((host) => ({ host, count: 1 })), forms } });
const ids = (pages, parity = {}) => unnamed(servicesOf(pages), parity).map((s) => s.id);

check('the customer\'s domain, with a country\'s second level', () => { assert.equal(domainOf('www.a.co.uk'), 'a.co.uk'); assert.equal(domainOf('api.b.example.com'), 'example.com'); assert.equal(domainOf('x.com'), 'x.com'); });
check('a service of the site\'s own domain is named by its path, one of a subdomain by its host; plumbing is none', () => {
  const s = servicesOf([page('a', { endpoints: [data('www.site.test', '/api/shares', { query: ['id'] }), data('chat.site.test', '/free'), data('www.site.test', '/_next/data/x.json'), data('www.site.test', '/libs/csrf/token.json')] }), page('b', { endpoints: [data('site.test', '/api/shares')] })]);
  assert.deepEqual(s.map((r) => [r.id, r.group, r.pages]), [['/api/shares', 'own', ['a', 'b']], ['chat.site.test', 'own', ['a']]]); assert.match(s[0].does[0], /asked with id/); assert.match(s[1].does[0], /^GET \/free /);
});
check('companies that measure or advertise are one line, with their names; consent, chat and unknown ones stand alone', () => {
  const l = serviceLines(servicesOf([page('a', { scripts: ['www.googletagmanager.com', 'connect.facebook.net', 'cdn.cookiehub.eu', 'widget.intercom.io', 'cdn.unknown.test', 'cdn.jsdelivr.net'] })]));
  assert.equal(l.length, 4, l.join('\n')); assert.match(l.join('\n'), /^consent: CookieHub/m); assert.match(l.join('\n'), /^chat: /m); assert.match(l.join('\n'), /^unknown\.test: script from cdn\.unknown\.test; 1 page \(a\)$/m); assert.match(l.at(-1), /^analytics and advertising: Google Tag Manager .*facebook\.net/);
});
check('what a player loads beside itself is the player\'s, on its pages only', () => {
  const film = { html: '<iframe src="//www.youtube.com/embed/x"></iframe>', scripts: ['static.doubleclick.net'] };
  assert.deepEqual(servicesOf([page('a', film)]).map((r) => r.id), ['video: YouTube']); assert.equal(servicesOf([page('a', film), page('b', { scripts: ['static.doubleclick.net'] })]).length, 2);
});
check('named: a feature that holds its address, host, name or kind, a typed value, or a reason to leave it out', () => {
  const p = [page('a', { endpoints: [data('www.site.test', '/api/shares')], scripts: ['www.googletagmanager.com', 'cdn.cookiehub.eu'] })]; assert.equal(ids(p).length, 3);
  assert.deepEqual(ids(p, { fixed: [{ value: '7', source: '/api/shares' }], features: [{ id: 'c', checks: [{ type: 'consent-gate' }] }] }), ['tag manager: Google Tag Manager']);
  assert.deepEqual(ids(p, { leftOut: [{ service: 'analytics and advertising', why: 'the owner decides' }, { service: 'CookieHub', why: 'answers on its domain only' }, { service: '/api/shares' }] }), ['/api/shares'], 'without a reason it is not left out');
});
check('a form is named by its address, or by the check that uses it where it stands alone; the same fields elsewhere are the same form', () => {
  const p = [page('a', { forms: [form('https://www.site.test/send', ['email'])] }), page('b', { forms: [form('https://www.site.test/b', ['email'], { hasAction: false, method: 'get' })] }), page('c', { forms: [form('https://www.site.test/c', ['message'])] }), page('d', { forms: [form('https://www.site.test/d', [], { hasAction: false, method: 'get' })] })];
  assert.deepEqual(ids(p), ['form to www.site.test/send', 'form on /b', 'form to www.site.test/c']); assert.deepEqual(ids(p, { features: [{ id: 'n', checks: [{ type: 'form-flow', path: '/a' }] }] }), ['form to www.site.test/c']); assert.deepEqual(ids(p, { features: [{ id: 'n', feature: 'posts to /send' }] }).length, 2);
  const two = [page('a', { forms: [form('https://www.site.test/send', ['email']), form('https://www.site.test/c', ['message'])] })]; assert.equal(ids(two, { features: [{ checks: [{ type: 'form-flow', path: '/a' }] }] }).length, 2, 'two forms there: which one, nobody knows');
});
check('a consent service whose box stayed empty is said for the report; one that drew is not, nor one that is not there', () => {
  const civic = { scripts: ['cc.cdn.civiccomputing.com'] }; const p = (slug, html, d = civic) => page(slug, { ...d, html }); const box = '<body><div id="ccc" role="region" style="z-index: 9"></div>';
  const [l, ...more] = silentConsent([p('a', box), p('b', box)]); assert.match(l, /cookie button of Civic here\..*doesn't show it\. \(Its box is empty on 2 captured pages.*to do for the owner/); assert.equal(more.length, 0); assert.match(silentConsent([p('a', box)], ['Civic'])[0], /On your own domain the service shows it itself\./);
  const hub = (html) => ({ ...page('a', { scripts: ['cdn.cookiehub.eu'] }), html }); assert.match(silentConsent([hub('<div data-region="g0" class="x ch2 y"></div>')])[0], /CookieHub/); assert.deepEqual(silentConsent([hub('<div class="ch2"><div>Cookies</div></div>')]), []); assert.deepEqual(silentConsent([hub('<div class="ch2-x"></div>')]), []); assert.deepEqual(silentConsent([p('a', box), p('b', '<div id="ccc"><button>Cookies</button></div>')]), []); assert.deepEqual(silentConsent([p('a', '<p>none</p>'), p('b', box, {})]), []);
});
check('the file: what is not named first, then the rest; none without a capture', () => {
  const dir = mkdtempSync(join(tmpdir(), 'services-')); const cap = join(dir, 'pages'); mkdirSync(cap); const out = join(dir, 'd/services.md'); const parity = join(dir, 'parity.json'); const { html, ...p } = page('a', { endpoints: [data('www.site.test', '/api/shares'), data('www.site.test', '/api/stock')] });
  assert.deepEqual(writeServices({ capture: cap, parity, out }).all, []); assert.ok(!existsSync(out)); writeFileSync(join(cap, 'a.json'), JSON.stringify(p)); writeFileSync(parity, JSON.stringify({ features: [{ id: 'stock', updates: { source: '/api/stock' } }] }));
  const r = writeServices({ capture: cap, parity, out }); assert.equal(r.all.length, 2); assert.equal(r.missing.length, 1); assert.match(readFileSync(out, 'utf8'), /## Not in the feature list[^#]*\/api\/shares[^#]*## Named[^#]*\/api\/stock/); rmSync(dir, { recursive: true, force: true });
});
process.exit(failed ? 1 : 0);
