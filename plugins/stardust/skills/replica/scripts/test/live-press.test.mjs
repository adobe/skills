#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/**
 * What the scripts press on a customer's live page changes nothing there (stardust/scripts/live-lock.mjs is asked by each): the real commands against a
 * local page that counts what reaches it, and the lint rule that keeps the next script from pressing without asking.   node test/live-press.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 1500)}`); } };
const lint = new URL('../../../../evals/lint/live-press.mjs', import.meta.url);
if (existsSync(lint)) {
  const { judge } = await import(lint.href);
  check('lint: a press needs the shared lock; an exempt file may not get one press more', () => {
    assert.match(judge('a/b.mjs', 'await page.click(sel);', {}).join(), /presses without mayPress, lockChanges \(/); assert.match(judge('a/b.mjs', "import { mayPress } from 'live-lock.mjs';\nif (await mayPress(x)) await page.mouse.down();", {}).join(), /without lockChanges \(/);
    assert.deepEqual(judge('a/b.mjs', "import { lockChanges, mayPress } from 'live-lock.mjs';\nawait lockChanges(page); if ((await mayPress(x)).ok) await x.click();", {}), []);
    assert.deepEqual(judge('a/b.mjs', "// page.click(x)\nawait page.mouse.move(1, 2); await page.keyboard.press('Escape'); list.fill(0);", {}), []);
    assert.deepEqual(judge('a/b.mjs', 'x.click()', { 'a/b.mjs': [1, 'why'] }), []); assert.match(judge('a/b.mjs', 'x.click(); y.click()', { 'a/b.mjs': [1, 'why'] }).join(), /has 2 presses, EXEMPT knows 1/);
  });
}
const need = createRequire(import.meta.url); try { need.resolve('playwright'); } catch { console.log('skip  the commands (playwright not importable from the scripts dir)'); process.exit(failed ? 1 : 0); }

const got = []; // everything that is no plain load of the page
const PAGE = `<!doctype html><html lang="en"><title>shop</title><style>body{margin:0;font:16px sans-serif}header{display:flex;gap:20px;height:60px}.panel{position:absolute;top:60px;left:0;width:400px;height:200px;background:#eee}[hidden]{display:none}.slide{height:300px;background:#cde}.tall{height:1500px}</style>
<header><nav><button id="menu" aria-expanded="false">Products</button></nav><button id="buy">Add to basket</button></header><div class="panel" hidden><a href="/a">First</a><a href="/b">Second</a></div>
<main><div class="slider"><div class="slide">Slide</div><ul class="slick-dots"><li><button id="dot">1</button></li><li><button>2</button></li></ul></div><button id="more">Show more</button><div class="tall">Text</div><p id="late"></p></main>
<script>const send = (to) => fetch(to, { method: 'POST', body: '{}' }).catch(() => {});
menu.onclick = () => { const p = document.querySelector('.panel'); p.hidden = !p.hidden; menu.setAttribute('aria-expanded', String(!p.hidden)); send('/menu-count'); };
buy.onclick = () => send('/basket'); more.onclick = () => { more.textContent = 'Shown'; send('/more-count'); }; dot.onclick = () => { document.querySelector('.slide').textContent = 'First slide'; send('/dot-count'); setTimeout(() => {}, 0); };</script></html>`;
const s = createServer((q, r) => { if (q.method !== 'GET') got.push(`${q.method} ${q.url}`); r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(q.url === '/' ? PAGE : ''); }); await new Promise((ok) => { s.listen(0, '127.0.0.1', ok); });
const url = `http://127.0.0.1:${s.address().port}/`; const cwd = mkdtempSync(join(tmpdir(), 'live-press-'));
const run = (file, args) => new Promise((ok) => { const p = spawn(process.execPath, [fileURLToPath(new URL(file, import.meta.url)), ...args], { cwd }); let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; }); p.on('close', (code) => ok({ code, out })); });
try {
  const [a, b, c] = await Promise.all([run('../motion-observe.mjs', [url, 'motion.json', '--click', '#more', '--click', '#buy', '--wait', '300']), run('../stitch-shot.mjs', [url, 'shot.png', '1440']), run('../../../diff/scripts/chrome-explore.mjs', [url, 'chrome.json', '--width', '1440', '--plain', '--pace-ms', '0', '--reload-pause-ms', '0'])]);
  check('motion-observe: what shows something is pressed, what adds to the basket is not, and the record says why', () => {
    assert.equal(a.code, 0, a.out); const w = JSON.parse(readFileSync(join(cwd, 'motion.json'), 'utf8')); const l = w.widgets || w.widgetSamples; assert.equal(l[0].error, undefined); assert.ok(l[0].frames.length); assert.match(l[1].error, /not pressed: "Add to basket" would change something/); assert.match(a.out, /#buy NOT PRESSED/); assert.match(a.out, /stopped.*more-count/);
  });
  check('stitch-shot: the slider goes back to its first slide', () => assert.equal(b.code, 0, b.out));
  check('chrome-explore: the menu is opened, the basket button is listed and not pressed', () => {
    assert.equal(c.code, 0, c.out); const l = JSON.parse(readFileSync(join(cwd, 'chrome.json'), 'utf8')).widths[1440].controls; const of = (n) => l.find((x) => x.name === n); assert.ok(of('Products').actions.click.opened, JSON.stringify(l).slice(0, 600)); assert.equal(of('Add to basket').skipped, 'not-pressed'); assert.deepEqual(of('Add to basket').actions, {});
  });
  check('nothing reached the site, neither from a refused button nor from an allowed one', () => assert.deepEqual(got, []));
} finally { s.closeAllConnections(); s.close(); rmSync(cwd, { recursive: true, force: true }); }
console.log(failed ? `\nlive-press: ${failed} check(s) failed` : '\nlive-press: all checks passed'); process.exit(failed ? 1 : 0);
