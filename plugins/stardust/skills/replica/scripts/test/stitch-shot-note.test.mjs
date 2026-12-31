#!/usr/bin/env node
/* eslint-disable no-console, max-len, no-restricted-syntax, no-await-in-loop */
/**
 * A note that opens by itself is closed on the live page and written down by its words; on ours it is closed by those words,
 * whatever its class. A note only ours has stays, and so shows in the picture. In a real Chrome.
 *   node test/stitch-shot-note.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newContext, openBrowser } from '../../../stardust/scripts/browser.mjs';
import { cameWhen } from '../stitch-shot.mjs';
import { NOTE_MS, dismissOverlays } from '../../../stardust/scripts/live-session.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)); const dir = mkdtempSync(join(tmpdir(), 'note-'));
const WORDS = 'Check your site for free <ul><li>See what holds it back</li><li>No card needed</li></ul>'; const OTHER = 'Winter sale <p>Ten percent off every order until Sunday</p>';
// the header holds the menu and the note: only the note goes. It opens after `ms`
const page = (cls, words, ms, label = 'aria-label="Close"') => `<!doctype html><title>A page</title><style>body{margin:0;font:16px/24px sans-serif}.n{display:none;position:absolute;top:60px;right:20px;width:300px;height:200px;background:#cde}.n.on{display:block}main{height:1500px}</style>
  <header><nav><a href="/a">Articles</a> <a href="/t">Tools</a></nav>${cls ? `<div class="n ${cls}"><h3>${words}</h3><button ${label}></button></div>` : ''}</header><main><h1>What stands here</h1></main>
  <script>const n=document.querySelector('.n');if(n){setTimeout(()=>n.classList.add('on'),${ms});n.querySelector('button').onclick=()=>n.classList.remove('on')}</script>`;
const PAGES = { live: page('header-popup', WORDS, 1500), ours: page('header-hint', WORDS, 1500), late: page('header-hint', WORDS, 2500, 'class="x"'), other: page('header-popup', OTHER, 1500), none: page('', '', 0) };
// the header leaves the window while one scrolls down, and hides its open note; up again both are back
const leaving = (html) => html.replace('</style>', 'header{position:fixed;top:0;left:0;right:0;height:60px}header.away{top:-60px}header.away .n{visibility:hidden}main{height:9000px}</style>').replace('<script>', "<script>let was=0;addEventListener('scroll',()=>{document.querySelector('header').classList.toggle('away',scrollY>was&&scrollY>100);was=scrollY});");
PAGES.leaving = leaving(page('header-hint', WORDS, 2500)); PAGES.stuck = PAGES.ours.replace('n.classList.remove(', 'void ('); PAGES.empty = leaving(PAGES.none);
const srv = createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(PAGES[q.url.slice(1)] || ''); }); await new Promise((ok) => { srv.listen(0, '127.0.0.1', ok); }); const base = `http://127.0.0.1:${srv.address().port}`;
const shot = async (name, page_, notes) => {
  const out = join(dir, `${name}.png`); const args = [join(HERE, '../stitch-shot.mjs'), `${base}/${page_}`, out, '--width', '1000', '--settle', ...(name === 'live' ? [] : ['--build', '--still']), ...(notes ? ['--notes', notes] : [])];
  const p = spawn(process.execPath, args); let err = ''; p.stderr.on('data', (d) => { err += d; }); p.stdout.on('data', () => {}); const code = await new Promise((ok) => { p.on('close', ok); }); assert.equal(code, 0, err);
  return { png: readFileSync(out), ...JSON.parse(readFileSync(out.replace('.png', '.capture.json'), 'utf8')) };
};
let failed = 0; const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message}`); } };
const record = (name, v) => { const f = join(dir, name); writeFileSync(f, JSON.stringify(v)); return f; };
try {
  const live = await shot('live', 'live'); const same = record('same.json', live); const nothing = record('nothing.json', { closedNotes: [] }); const old = record('old.json', {});
  const [ours, other, before, none] = [await shot('ours', 'ours', same), await shot('other', 'other', nothing), await shot('before', 'other', old), await shot('none', 'none', nothing)];
  await check('on the live page: closed, and written down by its words, without those of the header around it', () => assert.deepEqual(live.closedNotes, ['Check your site for free See what holds it back No card needed']));
  await check('and at which second it had come: not there when the page was loaded, found at the first look, 3 s later', () => { assert.equal(live.overlays.length, 1, JSON.stringify(live.overlays)); const [{ what, after, at }] = live.overlays; assert.equal(what, 'note'); assert.equal(after, 0); assert.ok(at >= 3 && at < 6, `${at}`); assert.deepEqual(none.overlays, []); });
  await check('the look before is the last one that would have found it', () => {
    assert.deepEqual(cameWhen({ looks: [13000, 14500, 16000, 17500], seen: [{ what: 'consent', at: 13000 }, { what: 'note', at: 17600 }] }, 10000, null), [{ what: 'consent', after: 0, at: 3 }, { what: 'note', after: 6, at: 7.6 }]);
    assert.deepEqual(cameWhen({ looks: [22000, 23500], seen: [{ what: 'consent', at: 22000 }, { what: 'note', at: 23500 }] }, 10000, [13000, 14500, 19000]), [{ what: 'consent', after: 3, at: 12 }, { what: 'note', after: 9, at: 13.5 }]);
  });
  await check('on ours: closed by its words under another class, written down too, and gone from the picture', () => { assert.deepEqual(ours.closedNotes, live.closedNotes); assert.ok(ours.png.equals(none.png)); });
  await check('on ours: closed too where the header had hidden it on the way down, for the picture shows it at the top', async () => { const [o, n] = [await shot('leaving', 'leaving', same), await shot('empty', 'empty', nothing)]; assert.deepEqual(o.closedNotes, live.closedNotes); assert.ok(o.png.equals(n.png)); });
  await check('one whose control closes nothing is told, by its words', async () => { const s = await shot('stuck', 'stuck', same); assert.deepEqual([s.closedNotes, s.stuckNotes], [[], live.closedNotes]); assert.ok(!s.png.equals(none.png)); assert.equal(ours.stuckNotes, undefined); });
  await check('a note the live page did not have stays, also with a class that says pop-up', () => { assert.deepEqual(other.closedNotes, []); assert.ok(!other.png.equals(none.png)); });
  await check('a record from before the words were written down: closed by the class, as it was', () => { assert.equal(before.closedNotes.length, 1); assert.ok(before.png.equals(none.png)); });
  const browser = await openBrowser({ mode: 'chrome' });
  const close = async (name, notes) => { const c = await newContext(browser, { viewport: { width: 1000, height: 900 } }); const p = await c.newPage(); await p.goto(`${base}/${name}`); const d = await dismissOverlays(p, { notes, lateWindowMs: NOTE_MS, settleMs: 100, saveState: false }); const open = await p.locator('.n.on').count(); await c.close(); return { notes: d.notes, open }; };
  await check('before the actions are used: one that opens a little later is waited for; other words are not touched', async () => { assert.deepEqual(await close('late', live.closedNotes), { notes: live.closedNotes, open: 0 }); assert.deepEqual(await close('other', live.closedNotes), { notes: [], open: 1 }); });
  await browser.close();
} finally { srv.close(); rmSync(dir, { recursive: true, force: true }); }
console.log(failed ? `\nstitch-shot-note: ${failed} check(s) failed` : '\nstitch-shot-note: all checks passed'); process.exit(failed ? 1 : 0);
