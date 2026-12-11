#!/usr/bin/env node
// skills/diff/scripts/test/content-presence.test.mjs — the content-presence.mjs differ (#125 D2), no browser:
// alignHeadings (LCS by text, prefix tolerance), diffPresence — HIDDEN LINK ×n for links present but clipped,
// MISSING LINK for absent ones, MOVED LINK when present in another band, cross-kind matching (an origin
// button served as a link is not missing), session-variable regions compared as counts (never MISSING) while
// HIDDEN still counts, CONTROL STATE for a sort trigger, HEADING AS TEXT when the text survives as plain
// text, scope = whole page when one side lacks <main>, chrome items excluded by default; formatReport lines;
// --help in an empty cwd; --folded (collapsed disclosures + media URLs present) pure and, where playwright is
// importable, end to end. Run: node <this file>.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { alignHeadings, diffPresence, formatReport, separateHosts } from '../content-presence.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'content-presence.mjs');
let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${String(e.message).split('\n').join('\n  ')}`); } };
const it = (kind, text, y, extra = {}) => ({ kind, text, y, x: 0, w: 100, h: 20, state: 'visible', variable: false, inRoot: true, inChrome: false, path: 'p', ...extra });
const inv = (items, root = 'main') => ({ docH: 3000, pageW: 1440, root, items });

check('alignHeadings: LCS in order, prefix-tolerant for long texts', () => {
  assert.deepEqual(alignHeadings(['a', 'b', 'c'], ['a', 'c']), [{ oi: 0, ei: 1 }, { oi: 2, ei: 1 }].map((p, i) => [{ oi: 0, ei: 0 }, { oi: 2, ei: 1 }][i]));
  assert.deepEqual(alignHeadings(['help center topics'], ['help center topics and more']), [{ oi: 0, ei: 0 }]);
  assert.deepEqual(alignHeadings(['x'], ['y']), []);
});
check('HIDDEN LINK ×n when the served links exist but are clipped; exit criterion counts them', () => {
  const o = inv([it('heading', 'Coupons', 100, { level: 1 }), ...Array.from({ length: 3 }, (_, i) => it('link', 'View details', 200 + i * 10, { href: '/d' }))]);
  const e = inv([it('heading', 'Coupons', 100, { level: 1 }), ...Array.from({ length: 3 }, (_, i) => it('link', 'View details', 200 + i * 10, { href: '/d', state: 'hidden' }))]);
  const r = diffPresence(o, e);
  const f = r.findings.find((x) => x.kind === 'HIDDEN LINK');
  assert.ok(f && f.n === 3, JSON.stringify(r.findings)); assert.equal(r.totals.hidden, 3); assert.equal(r.totals.missing, 0); assert.equal(r.bands[1].eds.linkHidden, 3);
});
check('MISSING LINK when absent, MOVED LINK when visible in another band, EXTRA LINK for build-only', () => {
  const o = inv([it('heading', 'A', 100, { level: 2 }), it('link', 'Contact', 150, { href: '/c' }), it('heading', 'B', 500, { level: 2 }), it('link', 'Careers', 550, { href: '/j' })]);
  const e = inv([it('heading', 'A', 100, { level: 2 }), it('heading', 'B', 500, { level: 2 }), it('link', 'Contact', 550, { href: '/c' }), it('link', 'Newsroom', 560, { href: '/n' })]);
  const r = diffPresence(o, e);
  assert.deepEqual(r.findings.map((x) => x.kind).sort(), ['EXTRA LINK', 'MISSING LINK', 'MOVED LINK']);
  assert.equal(r.totals.missing, 1);
});
check('cross-kind: an origin button served as a link is present; an origin link served as a button is present', () => {
  const o = inv([it('heading', 'H', 10, { level: 1 }), it('button', 'Sign in', 20), it('link', 'Join', 30, { href: '/j' })]);
  const e = inv([it('heading', 'H', 10, { level: 1 }), it('link', 'Sign in', 20, { href: '/s' }), it('button', 'Join', 30)]);
  const r = diffPresence(o, e);
  assert.equal(r.findings.length, 0, JSON.stringify(r.findings));
});
check('session-variable region: counts only (never MISSING), HIDDEN still 🔴', () => {
  const o = inv([it('heading', 'H', 10, { level: 1 }), ...Array.from({ length: 6 }, (_, i) => it('link', `Coupon ${i}`, 100 + i, { href: '/c', variable: true }))]);
  const e = inv([it('heading', 'H', 10, { level: 1 }), ...Array.from({ length: 2 }, (_, i) => it('link', `Other ${i}`, 100 + i, { href: '/o', variable: true })), it('link', 'Clipped one', 120, { href: '/x', variable: true, state: 'hidden' })]);
  const r = diffPresence(o, e);
  assert.ok(!r.findings.some((x) => x.kind === 'MISSING LINK'), JSON.stringify(r.findings));
  assert.ok(r.findings.some((x) => x.kind === 'COUNT LINKS'));
  assert.equal(r.totals.hidden, 1); assert.equal(r.bands[1].variable, true);
});
check('CONTROL STATE for a trigger with the same label and a different value; COUNT control matched by via', () => {
  const o = inv([it('heading', 'H', 10, { level: 1 }), it('control', '', 20, { label: 'sort by', value: 'Recommended', via: 'trigger' }), it('control', '', 30, { label: 'count coupon', value: '285', via: 'count' })]);
  const e = inv([it('heading', 'H', 10, { level: 1 }), it('control', '', 20, { label: 'sort by', value: 'Expiration Date', via: 'trigger' }), it('control', '', 30, { label: 'count coupon', value: '284', via: 'count' })]);
  const r = diffPresence(o, e);
  assert.equal(r.findings.filter((x) => x.kind === 'CONTROL STATE').length, 2, JSON.stringify(r.findings)); assert.equal(r.totals.controlState, 2); assert.equal(r.totals.structural, 0);
});
check('a specifically labelled control with no counterpart is CONTROL MISSING (never paired by ordinal); generic ones pair by ordinal', () => {
  const o = inv([it('heading', 'H', 10, { level: 1 }), it('control', '', 20, { label: 'rebate help', value: 'rebate help', via: 'trigger' }), it('control', '', 25, { label: 'trigger', value: 'Menu A', via: 'trigger' })]);
  const e = inv([it('heading', 'H', 10, { level: 1 }), it('control', '', 20, { label: 'trigger', value: 'Menu B', via: 'trigger' })]);
  const r = diffPresence(o, e);
  assert.ok(r.findings.some((x) => x.kind === 'CONTROL MISSING' && /rebate/.test(x.msg)));
  assert.ok(r.findings.some((x) => x.kind === 'CONTROL STATE' && /Menu A.*Menu B/.test(x.msg)));
});
check('HEADING AS TEXT (🟡) when the text is served as plain text; MISSING HEADING (🔴) when it is gone', () => {
  const o = inv([it('heading', 'Rx information', 100, { level: 3 }), it('heading', 'Gone', 300, { level: 2 })]);
  const e = inv([it('text', 'Rx information', 100)]);
  const r = diffPresence(o, e);
  assert.ok(r.findings.some((x) => x.kind === 'HEADING AS TEXT' && x.sev === '🟡'));
  assert.ok(r.findings.some((x) => x.kind === 'MISSING HEADING' && x.sev === '🔴')); assert.equal(r.totals.missingHeadings, 1);
});
check('scope: whole page when one side has no root; chrome items excluded unless { chrome: true }', () => {
  const o = inv([it('link', 'Promo strip', 5, { href: '/p', inRoot: null, inChrome: true }), it('link', 'Body link', 400, { href: '/b', inRoot: null })], null);
  const e = inv([it('link', 'Body link', 400, { href: '/b', inRoot: true })], 'main');
  assert.equal(diffPresence(o, e).scope, 'page');
  assert.equal(diffPresence(o, e).findings.length, 0);
  assert.equal(diffPresence(o, e, { chrome: true }).totals.missing, 1);
});
check('folded: a served item collapsed in a closed accordion / tab panel is present; without folded it stays MISSING; an absent link is MISSING either way', () => {
  const o = inv([it('heading', 'H', 10, { level: 1 }), it('heading', 'Panel two', 50, { level: 3 }), it('link', 'Supplier A', 100, { href: '/a' }), it('link', 'Gone', 120, { href: '/g' })]);
  const e = inv([it('heading', 'H', 10, { level: 1 }), it('heading', 'Panel two', 50, { level: 3, state: 'collapsed' }), it('link', 'Supplier A', 60, { href: '/a', state: 'collapsed' })]);
  const plain = diffPresence(o, e);
  assert.equal(plain.totals.missingLinks, 2, JSON.stringify(plain.findings)); assert.equal(plain.totals.missingHeadings, 1);
  const r = diffPresence(o, e, { folded: true });
  assert.deepEqual(r.findings.filter((x) => x.sev === '🔴').map((x) => `${x.kind} ${x.text}`), ['MISSING LINK Gone']);
  assert.equal(r.totals.collapsed, 2);
});
check('folded: an origin media link whose URL the served page carries (video src, embed, data-*) is present; another media URL is not', () => {
  const vid = (t, u) => it('link', t, 100, { href: new URL(`https://${u}`).pathname, url: u, media: true });
  const o = inv([it('heading', 'H', 10, { level: 1 }), vid('https://cdn.example/p/1/a.mp4', 'cdn.example/p/1/a.mp4'), vid('Watch', 'cdn.example/p/1/b.mp4')]);
  const e = { ...inv([it('heading', 'H', 10, { level: 1 })]), media: ['cdn.example/p/1/a.mp4'] };
  assert.equal(diffPresence(o, e).totals.missingLinks, 2);
  const r = diffPresence(o, e, { folded: true });
  assert.deepEqual(r.findings.filter((x) => x.kind === 'MISSING LINK').map((x) => x.text), ['Watch']); assert.equal(r.totals.mediaMatched, 1);
});
check('formatReport: band table + Content/Findings lines', () => {
  const o = inv([it('heading', 'H', 10, { level: 1 }), it('link', 'A', 20, { href: '/a' })]);
  const r = diffPresence(o, inv([it('heading', 'H', 10, { level: 1 })]));
  const s = formatReport(r);
  assert.match(s, /\| band \| heading/); assert.match(s, /MISSING LINK: "A"/); assert.match(s, /Content: MISSING 1/); assert.match(s, /Findings: 1 \(1 structural/);
});
check('separateHosts: the two sides load at once only on two hosts (host:port, case-insensitive); the same host or an unreadable URL keeps the origin first', () => {
  assert.deepEqual([['https://www.origin.example/a', 'https://main--site--org.aem.page/a'], ['http://10.0.0.5:8781/a', 'http://10.0.0.5:8782/a'], ['https://Origin.example/a', 'https://origin.example/b'], ['http://localhost:8791/a.html', 'http://localhost:8791/b.html'], ['not a url', 'https://origin.example/']].map(([o, e]) => separateHosts(o, e)), [true, true, false, false, false]);
});
check('--help exits 0 in an empty cwd and writes nothing', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'content-presence-help-'));
  const r = spawnSync(process.execPath, [SCRIPT, '--help'], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0); assert.match(r.stdout, /Usage: node content-presence\.mjs/); assert.deepEqual(readdirSync(cwd), []);
  rmSync(cwd, { recursive: true, force: true });
});
const copyWithoutMaster = () => {
  const root = mkdtempSync(join(tmpdir(), 'diff-nomaster-'));
  const copy = join(root, 'a', 'b');
  cpSync(join(HERE, '..'), copy, { recursive: true, filter: (src) => !src.endsWith('/test') });
  return { root, copy };
};
await check('a copy without the master scripts answers --help, no stack trace', () => {
  const { root, copy } = copyWithoutMaster();
  try {
    const r = spawnSync(process.execPath, [join(copy, 'content-presence.mjs'), '--help'], { encoding: 'utf8', timeout: 15000 });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(!r.stderr.includes('    at '), r.stderr);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
let playwright = true;
try { await import('playwright'); } catch { playwright = false; }
if (!playwright) console.log('skip  e2e --folded (playwright not importable here)');
else {
  const V = 'https://media.example/p/1/playManifest/entryId/0_ab/a.mp4';
  const V2 = 'https://media.example/p/1/b.mp4';
  const ORIGIN = `<main><h1>Title</h1><a href="/a">Supplier A</a><h3>Panel two</h3><a href="/t">Tab link</a><a href="${V}">${V}</a><a href="/g">Gone</a><a href="/s">Still gone</a><a href="/c">Classed</a><a href="${V2}">Watch</a></main>`;
  const SERVED = `<style>details:not([open]) > :not(summary){display:none}</style><main><h1>Title</h1>
    <details><summary>Group</summary><a href="/a">Supplier A</a></details>
    <div class="tabs"><button role="tab" aria-selected="true" aria-controls="p1">One</button><button role="tab" aria-controls="p2">Two</button><div id="p1" role="tabpanel">first</div><div id="p2" role="tabpanel" hidden><h3>Panel two</h3><a href="/t">Tab link</a></div></div>
    <div class="video"><video src="${V}"></video></div><div style="display:none"><a href="/g">Gone</a><video src="${V2}"></video></div>
    <details><summary>More</summary><div hidden><a href="/s">Still gone</a></div></details><div class="tabs-panel" hidden><a href="/c">Classed</a></div></main>`;
  const server = createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end(req.url.startsWith('/served') ? SERVED : ORIGIN); });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const run = (extra) => new Promise((r) => { const c = spawn(process.execPath, [SCRIPT, `${base}/origin`, `${base}/served`, '--plain', '--settle-passes', '1', '--json', ...extra]); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.on('close', (code) => r({ code, json: JSON.parse(out) })); });
  const [folded, plain] = [await run(['--folded']), await run([])];
  server.close();
  check('e2e --folded: a closed <details>, a hidden tab panel and a <video src> carry the origin content; still MISSING (exit 2): a link in a plain display:none box, one hidden even with its <details> open, one in a tab-classed box no control opens, a media URL only on a hidden player; without --folded all eight are 🔴', () => {
    const red = (r) => r.json.findings.filter((f) => f.sev === '🔴').map((f) => `${f.kind} ${f.text}`);
    assert.deepEqual(red(folded), ['MISSING LINK gone', 'MISSING LINK still gone', 'MISSING LINK classed', 'MISSING LINK watch']); assert.equal(folded.code, 2);
    assert.equal(folded.json.totals.collapsed, 3); assert.equal(folded.json.totals.mediaMatched, 1);
    assert.equal(red(plain).length, 8, red(plain).join('; ')); assert.equal(plain.json.eds.media, undefined);
  });
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
