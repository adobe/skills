/* eslint-disable no-console, max-len */
// The customer's own files behind links: which ones, what an answer means, what is asked for how often, and which of our links are left. No request: `ask` is ours.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ASKED_APART, ASKED_MAX, CODE_ALL, CODE_MAX, PDF_MAX, addressOf, cdnLines, copyLines, filesIn, filesOf, isOwn, judge, leftFiles, leftLine, nameOf, ownHosts, recordOrNone, redirectRows, rowsLeft, staysLines, take } from '../site-files.mjs';

let failed = 0; const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.error(`✗ ${name}\n  ${e.stack}`); } };
const SITE = 'https://www.example.com/'; const pdf = (n = 20) => Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(n)]);
const res = (body, { status = 200, type = 'application/pdf', ...h } = {}) => new Response(body, { status, headers: { 'content-type': type, ...h } });
const imgs = (...l) => ({ media: { imgs: l.map((src) => ({ src })) } });

await check('an address: the fragment goes, the query stays, other schemes and pages are none', () => {
  assert.equal(addressOf('/docs/Plan.PDF?v=2#page=3', SITE), 'https://www.example.com/docs/Plan.PDF?v=2'); assert.equal(addressOf('http://www.example.com/a.pdf', SITE), 'https://www.example.com/a.pdf');
  assert.equal(addressOf('/plan', SITE), null); assert.equal(addressOf('mailto:a@example.com', SITE), null); assert.equal(addressOf('/film.mp4', SITE), null);
});
await check('own hosts: the domain with its subdomains, and a host with a good part of the pictures on half of the pages; not a badge', () => {
  const pages = [1, 2, 3].map((n) => [`https://cdn.example.net/${n}a.jpg`, `https://cdn.example.net/${n}b.jpg`, 'https://badge.example.org/b.png', `/own/${n}.jpg`]); const h = ownHosts(SITE, pages);
  assert.deepEqual(h, { site: 'example.com', extra: ['cdn.example.net'] }); assert.ok(isOwn('https://files.example.com/a.pdf', h)); assert.ok(isOwn('https://cdn.example.net/a.pdf', h)); assert.ok(!isOwn('https://badge.example.org/a.pdf', h)); assert.ok(!isOwn(`https://not${h.site}/a.pdf`, h));
});
await check('the links of a text: href and whole strings of a list; an address in a sentence is text', () => {
  assert.deepEqual(filesIn('<p>see https://www.example.com/said.pdf</p><a href="/a.pdf">a</a>', SITE), ['https://www.example.com/a.pdf']);
  assert.deepEqual(filesIn('{"data":[{"link":"https://www.example.com/list.pdf"}]}', SITE), ['https://www.example.com/list.pdf']);
  assert.deepEqual(filesIn('<div data-x="[&quot;https://www.example.com/in.pdf&quot;]"></div>', SITE), ['https://www.example.com/in.pdf']);
});
await check('which files: of captured pages and our documents, each once with its pages; another company\'s and our own are left out', () => {
  const r = filesOf({ source: SITE, pages: [{ slug: 'a', url: SITE, links: ['/x.pdf', '/x.pdf#2', 'https://other.example.org/y.pdf'], ...imgs('/1.jpg') }, { slug: 'b', url: `${SITE}b/`, links: ['../x.pdf', 'cal.ics'], ...imgs('/2.jpg') }], texts: [{ name: 'content/c.html', text: '<a href="/files/x.ics">x</a><a href="/media/home/own.pdf">m</a><a href="/made.ics">m</a><a href="https://www.example.com/only.pdf">o</a>' }], ours: ['/files/x.ics'], here: (p) => p === '/made.ics' });
  assert.deepEqual(r.files, [{ address: 'https://www.example.com/x.pdf', on: ['a', 'b'] }, { address: 'https://www.example.com/b/cal.ics', on: ['b'] }, { address: 'https://www.example.com/only.pdf', on: ['content/c.html'] }]);
});
await check('names: as the preview resolves them, a second one carries a part of its hash', () => {
  assert.equal(nameOf(`${SITE}d/Jahres%C3%BCbersicht_2025%20(final).PDF`), 'jahresubersicht-2025-final.pdf'); assert.match(nameOf(`${SITE}e/a.pdf`, new Set(['a.pdf'])), /^a-[0-9a-f]{6}\.pdf$/);
});
await check('what an answer means', async () => {
  const of = async (address, r, room) => { const { body, ...x } = await judge(address, r, room); return body ? { ...x, read: body.length } : x; }; const A = `${SITE}a.pdf`; const I = `${SITE}a.ics`;
  assert.deepEqual(await of(A, res(pdf())), { status: 200, state: 'taken', bytes: 29, type: 'application/pdf', read: 29 });
  assert.equal((await of(A, res('', { status: 404 }))).state, 'gone'); assert.equal((await of(A, res('', { status: 403 }))).state, 'refused'); assert.equal((await of(A, res('', { status: 429 }))).state, 'refused'); assert.equal((await of(A, res('', { status: 503 }))).state, 'unanswered');
  assert.equal((await of(A, res('<html>', { type: 'text/html; charset=utf-8' }))).state, 'unanswered'); assert.equal((await of(A, res('nothing'))).state, 'unanswered');
  const big = await of(A, res(pdf(), { 'content-length': String(PDF_MAX + 1) })); assert.equal(big.state, 'too large'); assert.equal(big.bytes, PDF_MAX + 1); assert.equal((await of(A, res(pdf(PDF_MAX)))).state, 'too large');
  assert.equal((await of(I, res('BEGIN:VCALENDAR', { type: 'text/calendar' }))).state, 'taken'); assert.match((await of(I, res(Buffer.alloc(CODE_MAX + 1), { type: 'text/calendar' }))).why, /a file of the repository may have/); assert.match((await of(I, res(Buffer.alloc(99), { type: 'text/calendar' }), 50)).why, /all files of the repository together/); assert.ok(CODE_ALL > CODE_MAX);
});
const project = async (answers, { record = null, now, pages, texts = [], root = mkdtempSync(join(tmpdir(), 'files-')) } = {}) => {
  const asked = []; const said = []; let busy = 0; const r = await take({ source: SITE, pages, texts, record, root, now, log: (l) => said.push(l), ask: async (a) => { assert.equal(busy, 0, 'one after the other'); busy += 1; asked.push(a); await new Promise((ok) => { setTimeout(ok, 2); }); busy -= 1; const x = answers[new URL(a).pathname]; if (x instanceof Error) throw x; return x(); } }); return { r, asked, said, root };
};
const page = (...links) => [{ slug: 'a', url: SITE, links }];
await check('each file once: into its folder by its kind, a second call asks for nothing, one whose link was changed to ours stays known', async () => {
  const answers = { '/x.pdf': () => res(pdf()), '/c.ics': () => res('BEGIN:VCALENDAR', { type: 'text/calendar' }), '/gone.pdf': () => res('', { status: 404 }) }; const one = await project(answers, { pages: page('/x.pdf', '/c.ics'), texts: [{ name: 'content/n.html', text: '<a href="https://www.example.com/gone.pdf">g</a>' }] });
  assert.deepEqual(one.asked, ['https://www.example.com/x.pdf', 'https://www.example.com/c.ics', 'https://www.example.com/gone.pdf']); const by = Object.fromEntries(one.r.files.map((f) => [new URL(f.address).pathname, f]));
  assert.equal(by['/x.pdf'].ours, '/media/files/x.pdf'); assert.ok(existsSync(join(one.root, 'stardust/current/files/x.pdf'))); assert.equal(by['/c.ics'].ours, '/files/c.ics'); assert.equal(readFileSync(join(one.root, 'files/c.ics'), 'utf8'), 'BEGIN:VCALENDAR'); assert.equal(by['/gone.pdf'].state, 'gone');
  const two = await project(answers, { record: one.r, root: one.root, pages: page('/x.pdf'), texts: [{ name: 'content/n.html', text: '<a href="/files/c.ics">c</a>' }] }); assert.deepEqual(two.asked, []); assert.deepEqual(two.r.files.map((f) => f.state).sort(), ['gone', 'taken', 'taken']); rmSync(one.root, { recursive: true });
});
await check('a refusal ends it for that host and is said once; no answer is tried again by the next call; a block page counts as a refusal', async () => {
  const x = await project({ '/1.pdf': () => res('', { status: 403 }) }, { pages: page('/1.pdf', '/2.pdf') }); assert.deepEqual(x.asked, ['https://www.example.com/1.pdf']); assert.deepEqual(x.r.files.map((f) => f.state), ['refused', 'refused']); assert.equal(x.said.length, 1); assert.match(x.said[0], /^NOW: .*none another way/);
  const y = await project({ '/1.pdf': new Error('socket') }, { pages: page('/1.pdf') }); assert.equal(y.r.files[0].state, 'unanswered'); const z = await project({ '/1.pdf': () => res(pdf()) }, { pages: page('/1.pdf'), record: y.r }); assert.equal(z.r.files[0].state, 'taken'); assert.equal(z.r.files[0].why, undefined);
  const b = await project({ '/1.pdf': Object.assign(new Error('stopped'), { name: 'BotChallengeError' }) }, { pages: page('/1.pdf', '/2.pdf') }); assert.deepEqual(b.asked.length, 1); assert.deepEqual(b.r.files.map((f) => f.state), ['refused', 'refused']);
});
await check('links that are left: to a file that is here or was never asked for; not to one that is too large, refused or gone, nor to ours', () => {
  const record = { source: SITE, hosts: { site: 'example.com', extra: [] }, files: [{ address: `${SITE}x.pdf`, state: 'taken', ours: '/media/files/x.pdf', on: ['a'] }, { address: `${SITE}big.pdf`, state: 'too large', bytes: 3e7, why: '28.6 MB, a PDF may have 20 MB', on: ['a'] }, { address: `${SITE}no.pdf`, state: 'refused', why: 'answers 403', on: ['a'] }] }; const none = () => false;
  assert.deepEqual(leftFiles(`<a href="${SITE}big.pdf">b</a><a href="${SITE}no.pdf">n</a><a href="/media/files/x.pdf">x</a><a href="/media/home/own.pdf">o</a><a href="https://other.example.org/y.pdf">y</a><p>${SITE}x.pdf</p>`, record, none), []);
  assert.deepEqual(leftFiles(`<a href="${SITE}x.pdf#page=2">x</a>`, record, none), [{ address: `${SITE}x.pdf`, ours: '/media/files/x.pdf' }]); const l = leftFiles('<a href="/new.pdf">n</a>', record, none); assert.equal(l[0].why, 'nobody has asked for it yet'); assert.deepEqual(leftFiles('<a href="/new.pdf">n</a>', record, (p) => p === '/new.pdf'), []);
  assert.match(leftLine(l), /^1 link to a file on the old site, .*new\.pdf \(nobody has asked/); assert.deepEqual(leftFiles('<a href="/new.pdf">n</a>', null), []); assert.deepEqual(staysLines(record).length, 2); assert.match(staysLines(record)[0], /big\.pdf \(a\) is too large for the new site: 28\.6 MB/);
});
await check('an address that never gives the file is asked for three times, ten minutes apart, not a fourth time; a call in between asks and does not count; then the owner reads what it answered and the page passes; asked anew when it is taken out', async () => {
  const answers = { '/1.pdf': () => res('<html>sign in', { type: 'text/html' }) }; let record = null; const link = `<a href="${SITE}1.pdf">1</a>`; const none = () => false;
  let t = Date.parse('2026-12-31T09:00:00Z'); const now = () => t; const call = async (n) => { const x = await project(answers, { pages: page('/1.pdf'), record, now }); record = x.r; assert.deepEqual([x.asked.length, record.files[0].asked], [1, n]); };
  for (let i = 1; i <= ASKED_MAX; i += 1) { await call(i); if (i === ASKED_MAX) break; t += ASKED_APART - 1; await call(i); assert.equal(record.files[0].state, 'unanswered'); if (i === 1) assert.match(leftLine(leftFiles(link, record, none)), /asked 1 of 3 times, the next counts from 09:10 UTC: site-files/); t += 1; if (i < ASKED_MAX) assert.match(leftLine(leftFiles(link, record, none)), new RegExp(`answers with a page, not with the file, asked ${i} of 3 times, the next counts from \\d\\d:\\d\\d UTC: site-files`)); }
  assert.equal(record.files[0].state, 'not to be had'); assert.deepEqual(leftFiles(link, record, none), []); assert.match(staysLines(record)[0], /1\.pdf \(a\) was asked for 3 times and did not come \(answers with a page, not with the file\)/);
  assert.deepEqual((await project(answers, { pages: page('/1.pdf'), record })).asked, []); assert.equal((await project({ '/1.pdf': () => res(pdf()) }, { pages: page('/1.pdf'), record: { ...record, files: [] } })).r.files[0].state, 'taken');
});
await check('broken off before the first answer: the record is there and says that nobody has asked; with no record at all the hosts come from the source', async () => {
  const saved = []; await assert.rejects(take({ source: SITE, pages: page('/1.pdf'), texts: [], record: null, ask: () => { throw new Error('never'); }, save: (x) => { saved.push(JSON.parse(JSON.stringify(x))); throw new Error('stopped'); } }), /stopped/); assert.deepEqual(saved[0].files.map((f) => f.state), [null]); assert.equal(leftFiles(`<a href="${SITE}1.pdf">1</a>`, saved[0], () => false)[0].why, 'nobody has asked for it yet');
  const was = process.cwd(); const dir = mkdtempSync(join(tmpdir(), 'files-')); process.chdir(dir); try { const r = recordOrNone(SITE); assert.equal(leftFiles(`<a href="${SITE}1.pdf">1</a>`, r)[0].why, 'nobody has asked for it yet'); assert.deepEqual(leftFiles('<a href="https://other.example.org/1.pdf">1</a>', r), []); assert.deepEqual(staysLines(r), []); } finally { process.chdir(was); rmSync(dir, { recursive: true }); }
});
await check('calendars and tables that came along are named with their day; a PDF is not', () => {
  const f = (address, x = {}) => ({ address: `${SITE}${address}`, on: ['a'], state: 'taken', ours: `/files/${address}`, at: '2026-12-31T09:00:00.000Z', ...x }); const l = copyLines({ files: [f('calendar.ics'), f('t.xlsx'), f('a.pdf'), f('b.csv', { state: 'gone' })] });
  assert.equal(l.length, 2); assert.equal(l[0], 'the file /files/calendar.ics (a) is a copy of 31 December 2026 of https://www.example.com/calendar.ics: if the site renews it, it needs a source of its own'); assert.deepEqual(copyLines(null), []);
});
await check('the old paths: rows for the sheet, a rule at the CDN where it cannot match; none for another host, for the same path, for a file that did not come; what a list has already is not said again', () => {
  const f = (address, ours, state = 'taken') => ({ address, ours, state, on: ['a'] }); const record = { source: SITE, files: [f(`${SITE}d/Plan_1.pdf`, '/media/files/plan-1.pdf'), f('https://example.com/x.pdf', '/media/files/x.pdf'), f(`${SITE}d/a%20b.pdf`, '/media/files/a-b.pdf'), f(`${SITE}get.pdf?id=2`, '/media/files/get.pdf'), f('https://files.example.com/y.pdf', '/media/files/y.pdf'), f(`${SITE}files/c.ics`, '/files/c.ics'), f(`${SITE}z.pdf`, undefined, 'gone')] };
  assert.deepEqual(redirectRows(record), { rows: [['/d/Plan_1.pdf', '/media/files/plan-1.pdf'], ['/x.pdf', '/media/files/x.pdf']], cdn: [['/d/a%20b.pdf', '/media/files/a-b.pdf'], ['/get.pdf?id=2', '/media/files/get.pdf']] });
  assert.equal(cdnLines(record)[0], "the old path of a file needs a rule at the CDN, the redirects sheet can't match it: /d/a%20b.pdf → /media/files/a-b.pdf"); assert.deepEqual(cdnLines(null), []);
  const dir = mkdtempSync(join(tmpdir(), 'files-')); const at = { tsv: join(dir, 'redirects.tsv'), json: join(dir, 'content/redirects.json') }; assert.equal(rowsLeft(record, at).length, 2); writeFileSync(at.tsv, '# rows\n/x.pdf\t/media/files/x.pdf\n'); assert.deepEqual(rowsLeft(record, at).map((x) => x[0]), ['/d/Plan_1.pdf']); mkdirSync(join(dir, 'content')); writeFileSync(at.json, '{"data":[{"Source":"/d/Plan_1.pdf","Destination":"/media/files/plan-1.pdf"}]}'); assert.deepEqual(rowsLeft(record, at), []); assert.deepEqual(rowsLeft(null, at), []); rmSync(dir, { recursive: true });
});
if (failed) { console.error(`\nsite-files: ${failed} failed`); process.exit(1); } console.log('\nsite-files: all checks passed');
