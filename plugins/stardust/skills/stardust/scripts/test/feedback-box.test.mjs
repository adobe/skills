#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/**
 * live-session feedbackBox / withoutFeedback: the survey box an outside service lays over a live page never comes, early or late, as a box or as a bar on a phone; the page asks for the
 * service all the same. The site's own feedback form stays, and a survey it has put into its text as a frame. With a real Chrome, whose name for the service leads to a server here: nothing
 * leaves this machine.   node test/feedback-box.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dismissOverlays, feedbackBox, feedbackOf, newContext, newLiveContext, openBrowser, uncounted } from '../browser.mjs';

const SKILLS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 1200)}`); } };
await check('only the scripts of services that are for feedback: no chat, form, review, A/B test or cookie service, no survey in a frame, no site whose name sounds alike', () => {
  for (const u of ['https://static.hotjar.com/c/hotjar-1.js?sv=7', 'https://script.hotjar.com/modules.js', 'https://zn1.siteintercept.qualtrics.com/SIE/?Q_ZID=1', 'https://nebula-cdn.kampyle.com/a/onsite/embed.js', 'https://resources.digital-cloud.medallia.eu/x.js', 'https://w.usabilla.com/a.js', 'https://survey.survicate.com/workspaces/1/web_surveys.js', 'https://gateway.foresee.com/a.js', 'https://deploy.mopinion.com/js/pastease.js', 'https://cl.qualaroo.com/ki.js']) assert.ok(feedbackBox(u), u);
  for (const u of ['https://www.googletagmanager.com/gtm.js?id=GTM-X', 'https://widget.intercom.io/widget/1', 'https://js.hsforms.net/forms/v2.js', 'https://embed.typeform.com/next/embed.js', 'https://widget.surveymonkey.com/collect/website/js/a.js', 'https://widget.trustpilot.com/a.js', 'https://www.googleoptimize.com/a.js', 'https://cdn.cookielaw.org/otSDKStub.js', 'https://a.ubembed.com/x.js', 'https://x.qualtrics.com/jfe/form/SV_1', 'https://www.example.com/feedback.js', 'https://nothotjar.example.com/a.js', 'data:text/javascript,1', 'no address']) assert.equal(feedbackBox(u), null, u);
  assert.equal(feedbackBox('https://surveys.hotjar.com/1', 'document'), null, 'a frame is the page\'s own doing');
});
await check('every host of the list is a feedback or measuring service in the vendor table', () => {
  const vendors = JSON.parse(readFileSync(join(SKILLS, 'dynamics/scripts/vendors.json'), 'utf8')).vendors; const list = readFileSync(join(SKILLS, 'stardust/scripts/live-session.mjs'), 'utf8').match(/FEEDBACK_HOSTS = `([^`]+)`/)[1].split(/\s+/);
  assert.deepEqual(list.filter((h) => { const v = vendors.find((x) => new RegExp(x.match, 'i').test(`https://${h}/x`)); return !v || v.class !== 'T' || !/^(feedback|analytics: session replay)/.test(v.role); }), []);
});

try { createRequire(import.meta.url).resolve('playwright/package.json'); } catch { console.log('skip  the browser (playwright not importable from the scripts dir)'); process.exit(failed ? 1 : 0); }
const listen = (answer) => new Promise((ok) => { const s = createServer(answer); s.listen(0, '127.0.0.1', () => ok({ s, port: s.address().port })); }); let hits = [];
/** The service: a box at the lower right, on a phone a bar with a button that opens it; `late` = after so many ms. It also opens when the page's button calls for it. */
const BOX = `(() => { const late = Number(new URL(document.currentScript.src).searchParams.get('late')); const show = () => { if (document.getElementById('survey_1')) return; const d = document.createElement('div'); d.id = 'survey_1'; d.className = '_hj-widget-container';
  d.innerHTML = innerWidth < 500 ? '<div class="hj-survey-bar" style="position:fixed;left:0;right:0;bottom:0;z-index:99;background:#3301c2;padding:10px"><button aria-label="Show survey" style="width:100%">Did you find the information on this page useful?</button></div>' : '<div class="hj-survey-box" style="position:fixed;right:24px;bottom:0;z-index:99;background:#3301c2;color:#fff;padding:20px"><button aria-label="Hide survey">v</button><p>Did you find the information on this page useful?</p><form><input name="why"><button>Next</button></form></div>'; document.body.append(d); };
  window.hj = show; setTimeout(show, late); })();`;
const service = await listen((q, r) => { hits.push(q.url); const frame = q.url.startsWith('/in-the-text'); r.writeHead(200, { 'content-type': frame ? 'text/html' : 'text/javascript' }); r.end(frame ? '<p id="w"></p><script src="/its-words.js"></script>' : q.url === '/its-words.js' ? "document.getElementById('w').textContent = 'A survey in the text'" : BOX); }); const H = `http://static.hotjar.com:${service.port}`;
const html = (late, frame = true) => `<!doctype html><title>x</title><body style="margin:0"><main><h1>Training</h1><p>${'Words of the page. '.repeat(40)}</p><button id="give" onclick="hj('open')">Give feedback</button><form id="own" action="/feedback"><label>Was this page useful? <textarea name="comment"></textarea></label><button>Send feedback</button></form>
 ${frame ? `<iframe id="in-text" src="${H}/in-the-text" width="300" height="100"></iframe>` : ''}</main><script>window.hj = window.hj || function () { (hj.q = hj.q || []).push(arguments); };</script>${late === null ? '' : `<script async src="${H}/c/hotjar-1.js?late=${late}"></script>`}</body>`;
const site = await listen((q, r) => { const u = new URL(q.url, 'http://x'); r.writeHead(200, { 'content-type': 'text/html' }); r.end(html(u.pathname === '/plain' ? null : u.searchParams.get('late') || '0', !u.searchParams.has('no-frame'))); }); const at = `http://127.0.0.1:${site.port}`;
const RULES = '--host-resolver-rules=MAP *.hotjar.com 127.0.0.1'; const browser = await openBrowser({ mode: 'plain', launchOptions: { headless: true, args: [RULES] } });
const visit = async (make, path, width) => {
  hits = []; const ctx = await make(browser, { viewport: { width, height: 800 } }); const page = await ctx.newPage(); const asked = []; const wrong = []; page.on('request', (q) => asked.push(q.url())); page.on('requestfailed', (q) => wrong.push(q.url())); page.on('pageerror', (e) => wrong.push(e.message));
  await page.goto(at + path, { waitUntil: 'load' }); const d = await dismissOverlays(page, { lateWindowMs: 1500 }); await page.click('#give'); await page.waitForTimeout(300); const picture = await page.screenshot({ fullPage: true });
  const r = await page.evaluate(() => ({ text: document.body.innerText, height: document.documentElement.scrollHeight, controls: [...document.querySelectorAll('button')].map((b) => b.innerText || b.getAttribute('aria-label')), own: !!document.querySelector('#own textarea')?.checkVisibility() }));
  const frame = await page.frames().find((f) => f.url().includes('/in-the-text'))?.evaluate(() => document.body.innerText).catch(() => ''); const service1 = feedbackOf(ctx); await ctx.close(); return { ...r, picture, asked, wrong, frame, service: service1, closed: d.marketing, scripts: hits.filter((u) => u.startsWith('/c/')) };
};
await check('without it the box is there, on a phone as a bar, and no closing of overlays takes it away (so this test would see one)', async () => { for (const [width, control] of [[1440, 'Next'], [360, 'Did you find the information on this page useful?']]) { const v = await visit(newContext, '/?late=0', width); assert.match(v.text, /Did you find/); assert.ok(v.controls.includes(control), v.controls.join()); assert.deepEqual(v.closed, []); } });
for (const width of [1440, 360]) {
  await check(`at ${width}: with the service, at once or late, the live page is to the pixel the one without it: text, height, controls and picture`, async () => {
    const plain = await visit(newLiveContext, '/plain', width); assert.deepEqual(plain.service, {});
    for (const late of [0, 900]) {
      const v = await visit(newLiveContext, `/?late=${late}`, width); for (const k of ['text', 'height', 'controls', 'own', 'frame']) assert.deepEqual(v[k], plain[k], k); assert.ok(v.picture.equals(plain.picture), 'another picture');
      assert.deepEqual(v.scripts, []); assert.ok(v.asked.some((u) => u.includes('/c/hotjar-1.js')), 'the page asks as before'); assert.deepEqual(v.wrong, []); assert.deepEqual(v.service, { 'hotjar.com': 1 }); assert.equal(v.own, true); assert.match(v.frame, /A survey in the text/);
    }
  });
}
await check('on a page of ours nothing reaches the service: no box, and the survey in its text stays an empty frame, for the customer\'s figures would count it', async () => {
  const ours = async (b, o) => { const c = await newContext(b, o); await uncounted(c, at); return c; }; const v = await visit(ours, '/?late=0', 1440); assert.deepEqual(v.scripts, []); assert.doesNotMatch(v.text, /Did you find/); assert.equal(v.frame.trim(), ''); assert.deepEqual(hits, []); assert.deepEqual(v.wrong, []);
});
await browser.close();
await check('dynamics-detect finds the service and nothing of its box; the site\'s own form it does find', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'feedback-')); hits = []; let out = '';
  const code = await new Promise((ok) => { const c = spawn(process.execPath, [join(SKILLS, 'dynamics/scripts/dynamics-detect.mjs'), '--urls', `${at}/?late=0&no-frame`], { cwd, env: { ...process.env, STARDUST_DIRECT: '1' } }); for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { out += d; }); c.on('close', ok); });
  const walk = (d) => readdirSync(d).flatMap((n) => { const f = join(d, n); return statSync(f).isDirectory() ? walk(f) : [f]; }); const all = walk(cwd).map((f) => readFileSync(f, 'utf8')).join('\n'); rmSync(cwd, { recursive: true, force: true });
  assert.equal(code, 0, out); assert.match(all, /static\.hotjar\.com/); assert.match(all, /comment/); assert.doesNotMatch(all, /Hide survey|Did you find|hj-survey/); assert.deepEqual(hits.filter((u) => u.startsWith('/c/')), []);
});
service.s.close(); site.s.close(); service.s.closeAllConnections(); site.s.closeAllConnections();
console.log(failed ? `\nfeedback-box: ${failed} check(s) failed` : '\nfeedback-box: all checks passed'); process.exit(failed ? 1 : 0);
