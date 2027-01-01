#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline, no-await-in-loop, no-restricted-syntax */
/**
 * A script that a run wrote itself, on the live site and on ours: made-up pages in a real Chrome, the script a process of its own in a project folder. Two hosts write down what reaches them.
 * Pressed by selector, by element.click(), by form.submit(), while the page still loads; sent by JavaScript in the page and beside it: nothing that acts may arrive, what only reads must.
 *   node test/own-script.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as front from '../browser.mjs';
import { realEntry } from '../own-playwright.mjs';
import { doorLines, isOwnScript, pastTheDoor } from '../own-script.mjs';

const HERE = fileURLToPath(new URL('..', import.meta.url)); const dir = mkdtempSync(join(tmpdir(), 'own-script-')); let ok = 0; let bad = 0;
const check = async (name, fn) => { try { await fn(); ok += 1; console.log(`ok   ${name}`); } catch (e) { bad += 1; console.log(`FAIL ${name}\n     ${e.message.split('\n').slice(0, 14).join('\n     ')}`); } };
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); }); let reached = []; let open = 0; let most = 0;
const PAGE = (other) => `<!doctype html><title>Page</title><body><h1>A page of the made-up site</h1><p>${'Some words that stand on it. '.repeat(20)}</p>
<button id="give" onclick="fetch('/give',{method:'POST',body:'1'})">Donate</button><button id="odd" onclick="fetch('/odd',{method:'POST',body:'1'})">Weather</button><button id="tab" onclick="this.textContent='Opened';fetch('/api/tab?n=2')">More</button>
<form id="f" method="post" action="/send"><input name="a"><button id="send">Go</button></form><a id="gift" href="/gift">Donate</a>
<script>fetch('${other}/reviews/21?page=1');fetch('/count',{method:'POST',body:'load'})</script></body>`;
let other = '';
const server = (who) => createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x'); reached.push(`${who} ${q.method} ${u.pathname}${u.search}`); r.setHeader('access-control-allow-origin', '*');
  if (u.pathname.startsWith('/slow')) { open += 1; most = Math.max(most, open); await wait(1200); open -= 1; }
  if (u.pathname === '/late.png') await wait(4000);
  if (u.pathname === '/wall') { r.setHeader('content-type', 'text/html'); r.end('<!doctype html><title>Verify</title><h1>Please verify you are a human</h1><div class="g-recaptcha" data-sitekey="x"></div><p>Access to this page has been denied. Press and hold. Complete the CAPTCHA to continue.</p>'); return; }
  if (/^\/($|late$|slow|page)/.test(u.pathname)) { r.setHeader('content-type', 'text/html'); r.end(PAGE(other).replace('<script>', u.pathname === '/late' ? '<img src="/late.png"><script>' : '<script>')); return; }
  r.setHeader('content-type', 'application/json'); r.end('{}');
});
const [one, two] = ['site', 'other'].map(server); for (const s of [one, two]) await new Promise((r) => { s.listen(0, '127.0.0.1', r); }); other = `http://service.test:${two.address().port}`;
const LIVE = `http://www.source.test:${one.address().port}`; const OURS = `http://127.0.0.1:${one.address().port}`;
mkdirSync(join(dir, 'stardust/build'), { recursive: true }); writeFileSync(join(dir, 'stardust/state.json'), JSON.stringify({ site: { originUrl: `${LIVE}/` }, pages: [] }));
/** Runs `code` as a script of the run: b = the browser, p = a page. → { out, reached } */
const script = async (code, cwd = dir) => {
  const f = join(dir, 'stardust/build/mine.mjs'); writeFileSync(f, `import { newPage, openBrowser } from ${JSON.stringify(pathToFileURL(join(HERE, 'browser.mjs')).href)};
const LIVE = '${LIVE}'; const OURS = '${OURS}'; const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const b = await openBrowser({ mode: 'plain', launchOptions: { args: ['--host-resolver-rules=MAP *.test 127.0.0.1'] } }); const p = await newPage(b);
try { ${code} } catch (e) { console.log('THROWN', e.message.split('\\n')[0]); } await wait(300); await b.close(); process.exit(0);`);
  reached = []; const c = spawn(process.execPath, [f], { cwd, env: { ...process.env, STARDUST_LIVE_PACE_MS: '0', TMPDIR: dir } }); let out = ''; for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { out += d; }); await new Promise((r) => { c.on('close', r); }); return { out, reached: [...reached] };
};
const acts = (l) => l.filter((x) => !/ (GET|OPTIONS) /.test(x)); const PRESSES = "await p.click('#give', { force: true, timeout: 3000 }); await p.evaluate(() => document.querySelector('#give').click()); await p.click('#odd'); await p.evaluate(() => fetch('/x', { method: 'POST', body: '1' }).catch(() => 0)); await p.evaluate(() => navigator.sendBeacon('/b', '1')); await p.click('#send'); await wait(500); await p.evaluate(() => document.querySelector('#f')?.submit()); await wait(500);";

await check('on ours every one of these presses reaches the host: the page does what it says', async () => { const { out, reached: l } = await script(`await p.goto(OURS); ${PRESSES}`); for (const x of ['/give', '/odd', '/send', '/x', '/b', '/count']) assert.ok(l.includes(`site POST ${x}`), `${x}: ${out} ${l}`); assert.doesNotMatch(out, /own script/); });
await check('on the live site nothing leaves: by selector, by element.click(), by form.submit(), by fetch, by a beacon, by the page itself; each refusal is a line with what to use', async () => {
  const { out, reached: l } = await script(`await p.goto(LIVE); ${PRESSES} console.log('done')`); assert.deepEqual(acts(l), [], out); assert.match(out, /done/); assert.ok(l.includes('site GET /') && l.includes('other GET /reviews/21?page=1'), 'the page itself loads');
  assert.match(out, /this loads the live site, one load of the 2 it gets at a time.*page-files/); assert.match(out, /not pressed on the live site: "Donate" would change something\. .*record\.json/); assert.match(out, /not pressed on the live site: a form's button/); assert.match(out, /stopped on the live site, it reached nobody: POST \S+\/odd, not a request that only reads/); assert.match(out, /POST \S+\/send, a form is never sent/);
});
await check('while the page still loads as well', async () => { const { out, reached: l } = await script("const g = p.goto(LIVE + '/late'); await p.waitForSelector('#gift', { state: 'attached' }); await p.evaluate(() => { document.querySelector('#give').click(); document.querySelector('#odd').click(); document.querySelector('#f').submit(); fetch('/x', { method: 'POST' }).catch(() => 0); }); await wait(300); console.log('pressed'); await g;"); assert.match(out, /pressed/); assert.deepEqual(acts(l), [], out); });
await check('what only reads goes through, a second page of the same tab too; a vote by GET at another company does not', async () => {
  const { out, reached: l } = await script(`await p.goto(LIVE); await p.click('#tab'); await p.evaluate(() => fetch('/1/indexes/a/queries', { method: 'POST', body: '{}' })); await p.evaluate((o) => fetch(o + '/reviews/22?page=2'), '${other}'); await p.evaluate((o) => fetch(o + '/v?item=7&dir=up').catch(() => 0), '${other}'); await wait(300); await p.goto(LIVE + '/page/two'); console.log(await p.title());`);
  for (const x of ['site GET /api/tab?n=2', 'site POST /1/indexes/a/queries', 'other GET /reviews/22?page=2', 'site GET /page/two']) assert.ok(l.includes(x), `${x}: ${out} ${l}`); assert.equal(l.filter((x) => x === 'other GET /reviews/21?page=1').length, 2, 'both pages asked for it'); assert.ok(!l.some((x) => /\/v\?item/.test(x))); assert.match(out, /Page/);
});
await check('no way around: a route of the script that goes on, context.request, a page of ours that writes to the live site', async () => {
  const { out, reached: l } = await script("await p.route('**/*', (r) => r.continue()); await p.goto(LIVE); await p.evaluate(() => fetch('/x', { method: 'POST' }).catch(() => 0)); await p.context().request.post(LIVE + '/y', { data: '1' }).catch((e) => console.log(e.message)); const q = await newPage(b); await q.goto(OURS); await q.evaluate((a) => fetch(a + '/z', { method: 'POST', mode: 'no-cors' }).catch(() => 0), LIVE); await wait(300);");
  assert.deepEqual(acts(l).filter((x) => x !== 'site POST /count'), [], out); assert.equal(acts(l).length, 1, 'ours counts its own load'); assert.match(out, /not sent: POST \S+\/y/);
});
// every export of browser.mjs is in one of these two: a new one breaks the first check below, and whoever adds it says here whether a page can be reached with it
const NO_PAGE = `acceptConsent attachOriginAuth beingDrawn botChallengeError browserIdentity browserTier browserUserAgent captchaMarker challengeMarker checkLanding chromeMajor consentAnswerInPage consentGoneInPage contextOptions defaultWaitUntil
denialMarker denialProbeInPage dismissOverlays documentUrl documentUrlInPage drawingUnsure dropLiveStorageState feedbackBox feedbackOf servicePopupShown installFastClose isChallengeResponse isInstalledChrome isLiveHttpUrl isNavigating isOurs isSourceChange isTransportError keepIn keepOursIn keptIn
layoutOverflow liveHostStateDir liveMaxParallel liveMaxWaitMs livePaceMs livePhase liveResponseSignalRecorded liveStateEnabled liveStateRoot liveStateTtlMs liveStopped liveThrottleDecision logLiveNavigation measures normalizeDenialText noteCloser
overlaysShowing paceLiveNavigation paceSlot pageDenial pageSizeInPage persistLiveStorageState platformLabel playwrightDisabledFeatures recordLiveBotSignal recordLiveNavigationSuccess redirectChain refuseBlockPage releaseOnExit resetLivePacing
resolveSiteAuth shadersOf shotPlan sourceChangedLine standardHeaders stealthEnabled stoppedLine tryAcquireLiveLock guarded uncounted uncountedScript withDeadline withInstalledChromeFlags withoutFeedback`.split(/\s+/);
const own = 'const { chromium } = await F.loadPlaywright(); const real = chromium.launch; chromium.launch = ({ channel, ...x } = {}) => real({ ...x, headless: true, args: [...(x.args || []), RULE] });'; // no window, and the made-up hosts
const REACH = { // each leaves an open page of the live site in q
  openBrowser: ['const q = await (await (await F.openBrowser(OPEN)).newContext()).newPage(); await q.goto(LIVE);'],
  loadPlaywright: [`${own} const q = await (await chromium.launch()).newPage(); await q.goto(LIVE);`,
    `${own} const c = await chromium.launchPersistentContext(DIR, { headless: true, args: [RULE] }); const q = c.pages()[0]; await q.goto(LIVE);`,
    `${own} const s = await chromium.launchServer({ headless: true, args: [RULE] }); const c = await (await chromium.connect(s.wsEndpoint())).newContext(); const q = await c.newPage(); await q.mainFrame().goto(LIVE);`],
  launchLiveBrowser: [`${own} const l = await F.launchLiveBrowser(chromium); const q = await (await F.newLiveContext(l, {})).newPage(); await F.gotoLive(q, LIVE, { source: true });`],
  launchStealthHeaded: [`${own} const l = await F.launchStealthHeaded(chromium); const q = await l.newPage(); await q.goto(LIVE);`],
  newContext: ['const q = await (await F.newContext(b)).newPage(); await q.goto(LIVE);'], newPage: ['const q = await F.newPage(b); await q.goto(LIVE);'], newLiveContext: ['const q = await (await F.newLiveContext(b, {})).newPage(); await q.goto(LIVE);'],
  goto: ['const q = p; await F.goto(q, LIVE);'], gotoLive: ['const q = p; await F.gotoLive(q, LIVE, { source: true });'], runLiveNavigation: ['const q = p; await F.runLiveNavigation(q, LIVE, () => q.goto(LIVE));'],
};
await check('every function browser.mjs exports is known here: as a way to a page, or as none', () => { assert.deepEqual(Object.keys(front).filter((k) => typeof front[k] === 'function').sort(), [...NO_PAGE, ...Object.keys(REACH)].sort()); });
await check('by every one of these ways the page is guarded: Donate and a POST reach nobody, also after the script has taken all routes away', async () => {
  for (const [name, ways] of Object.entries(REACH)) for (const [n, way] of ways.entries()) {
    const { out, reached: l } = await script(`const F = await import(${JSON.stringify(pathToFileURL(join(HERE, 'browser.mjs')).href)}); const RULE = '--host-resolver-rules=MAP *.test 127.0.0.1'; const OPEN = { mode: 'plain', launchOptions: { args: [RULE] } }; const DIR = ${JSON.stringify(join(dir, `profile-${n}`))};
${way} await q.click('#give', { force: true, timeout: 3000 }); await q.click('#odd'); await q.context().unrouteAll(); await q.context().unroute('**/*'); await q.evaluate(() => fetch('/x', { method: 'POST', body: '1' }).catch(() => 0)); console.log('tried');`);
    assert.ok(l.includes('site GET /') && /tried/.test(out), `${name} ${n}: ${out} ${l}`); assert.deepEqual(acts(l), [], `${name} ${n}: ${out}`);
  }
});
await check('the lock stays while a script takes its routes away: nothing that is sent in that moment leaves; its own route is gone, by its handler too', async () => {
  const { out, reached: l } = await script(`await p.goto(LIVE); await p.evaluate(() => { setInterval(() => fetch('/x', { method: 'POST', body: '1' }).catch(() => 0), 1); }); for (let i = 0; i < 60; i += 1) { await p.context().unrouteAll(); await p.context().unroute('**/*'); for (const go of [() => p.unrouteAll(), () => p.unroute('**/*')]) { await p.route('**/*', (r) => r.fallback()); await go(); } }
let n = 0; const count = (r) => { n += 1; return r.fallback(); }; for (const o of [p, p.context()]) { await o.route('**/api/**', count); await p.evaluate(() => fetch('/api/tab?n=3')); await o.unroute('**/api/**', count); await p.evaluate(() => fetch('/api/tab?n=4')); } console.log('counted', n);`);
  assert.deepEqual(acts(l), [], out); assert.match(out, /counted 2/); assert.equal(l.filter((x) => x === 'site GET /api/tab?n=4').length, 2, out);
});
await check('requests a script makes with playwright itself are held as well', async () => {
  const { out, reached: l } = await script(`const F = await import(${JSON.stringify(pathToFileURL(join(HERE, 'browser.mjs')).href)}); const { request } = await F.loadPlaywright(); const r = await request.newContext(); await r.post(LIVE + '/y', { data: '1' }).catch((e) => console.log(e.message.split('\\n')[0])); await r.post(OURS + '/ours', { data: '1' });`);
  assert.deepEqual(acts(l), ['site POST /ours'], out); assert.match(out, /own script\] not sent: POST http:\/\/www\.source\.test/);
});
await check('a script under stardust/ that imports playwright by its name is guarded as well; a tool gets the real one, and what is not handed on says so', async () => {
  const root = realpathSync(dir); const pack = join(root, 'stardust/node_modules/playwright'); assert.ok(existsSync(join(pack, 'index.cjs')), 'the first browser of a project puts it there'); assert.equal(readFileSync(join(pack, '../.gitignore'), 'utf8'), '*\n');
  const run = async (code, name = 'by-name.mjs', cwd = dir) => { const f = join(dir, 'stardust/build', name); writeFileSync(f, code); reached = []; const c = spawn(process.execPath, [f], { cwd, env: { ...process.env, STARDUST_LIVE_PACE_MS: '0', TMPDIR: dir } }); let out = ''; for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { out += d; }); await new Promise((r) => { c.on('close', r); }); return { out, reached: [...reached] }; };
  const RULE = "'--host-resolver-rules=MAP *.test 127.0.0.1'"; const go = `const b = await chromium.launch({ args: [${RULE}] }); const p = await b.newPage(); await p.goto('${LIVE}'); await p.click('#give', { force: true }); await p.click('#odd'); await p.evaluate(() => fetch('/x', { method: 'POST' }).catch(() => 0)); console.log('tried', !!devices['iPhone 13']); await b.close();`;
  for (const [name, head, tail] of [['by-name.mjs', "import { chromium, devices } from 'playwright';", ''], ['by-default.mjs', "import pw from 'playwright'; const { chromium, devices } = pw;", ''], ['by-require.cjs', "const { chromium, devices } = require('playwright'); (async () => {", '})();'], ['by-create.mjs', "import { createRequire } from 'node:module'; const { chromium, devices } = createRequire(import.meta.url)('playwright');", '']]) {
    const { out, reached: l } = await run(`${head} ${go} ${tail}`, name); assert.ok(l.includes('site GET /') && /tried true/.test(out), `${name}: ${out}`); assert.deepEqual(acts(l), [], `${name}: ${out}`); assert.match(out, /not pressed on the live site: "Donate"/);
  }
  assert.match((await run("import { test } from 'playwright/test'; test('x', () => {});")).out, /this part of playwright is not handed on.*openBrowser/); assert.match((await run("import 'playwright/lib/util';")).out, /not handed on/);
  assert.equal(realEntry(join(pack, 'index.cjs')).startsWith(pack), false); const tool = spawnSync(process.execPath, ['--input-type=module', '-e', `process.argv[1] = ${JSON.stringify(join(HERE, 'browser.mjs'))}; const { loadPlaywright } = await import(${JSON.stringify(pathToFileURL(join(HERE, 'browser.mjs')).href)}); const { chromium } = await loadPlaywright(); console.log(String(chromium.launch).includes('inPlace'), String(chromium.launch).includes('guard'));`], { cwd: join(dir, 'stardust'), encoding: 'utf8' }); assert.match(tool.stdout, /^false false/, tool.stdout + tool.stderr);
});
await check('at most two loads at a time, whoever asks', async () => { most = 0; const { out } = await script("await Promise.all([1, 2, 3, 4].map(async (n) => { const q = await newPage(b); await q.goto(LIVE + '/slow' + n); })); console.log('all');"); assert.match(out, /all/, out); assert.ok(most <= 2 && most > 0, `${most} at a time`); });
await check('a block page ends the loads: the next one is refused before it is asked for', async () => {
  let r = await script("await p.goto(LIVE + '/wall');"); assert.match(r.out, /THROWN bot challenge/, r.out); const stops = join(dir, 'stardust/replica/live-stopped'); assert.ok(existsSync(stops) && readdirSync(stops).length === 1);
  r = await script('await p.goto(LIVE);'); assert.match(r.out, /THROWN .*STOPPED: source\.test/, r.out); assert.deepEqual(r.reached, []); rmSync(stops, { recursive: true });
});
await check('started from another folder it is guarded as well: no live load there, and the line names the folder to start from; ours opens', async () => {
  for (const cwd of [join(dir, 'stardust/build'), tmpdir()]) {
    const { out, reached: l } = await script("await p.goto(OURS); console.log(await p.title()); await p.goto(LIVE);", cwd); assert.match(out, /Page/, out); assert.match(out, /THROWN \[own script\] not loaded: http:\/\/www\.source\.test\S+ .*start this script from \S*own-script-/, out); assert.equal(l.filter((x) => x === 'site GET /').length, 1, `${cwd}: ${l}`);
  }
});
await check('the tools of the plugin and their copy in a project are no scripts of a run', () => { const was = process.cwd(); process.chdir(dir); try { assert.equal(isOwnScript(join(HERE, 'browser.mjs')), false); assert.equal(isOwnScript(join(HERE, '../../replica/scripts/check-once.mjs')), false); assert.equal(isOwnScript(join(dir, 'stardust/build/mine.mjs')), true); assert.equal(isOwnScript(''), true, 'node -e'); } finally { process.chdir(was); } });
await check('scripts that start a browser by themselves are named, as a repair where they reach the live site', () => {
  rmSync(join(dir, 'stardust/build'), { recursive: true }); const was = process.cwd(); const put = (f, t) => { mkdirSync(join(dir, f, '..'), { recursive: true }); writeFileSync(join(dir, f), t); }; const start = "import { chromium } from 'playwright'; const b = await chromium.launch();";
  put('stardust/tools/a.mjs', `${start} await p.goto('https://www.source.test/x')`); put('stardust/tools/b.mjs', `${start} const l = JSON.parse(readFileSync('stardust/state.json')).pages; p.goto(l[0].url)`); put('stardust/tools/shot.mjs', `${start} p.goto('https://main--a--b.aem.page/')`); put('stardust/scripts/replica/ours.mjs', start); put('stardust/tools/far.mjs', "const { chromium } = createRequire('/app/node_modules/')('playwright'); await chromium.launch(); // www.source.test"); put('stardust/build/loaded.mjs', "import { loadPlaywright } from '../scripts/stardust/browser.mjs'; const { chromium } = await loadPlaywright(); await chromium.launch(); // https://www.source.test"); put('stardust/build/good.mjs', "import { openBrowser } from '../scripts/stardust/browser.mjs'; // https://www.source.test"); process.chdir(dir); const pack = 'stardust/node_modules/playwright'; assert.deepEqual(pastTheDoor('www.source.test').map((x) => x.file), ['stardust/tools/far.mjs'], 'by its name it is guarded'); rmSync(pack, { recursive: true });
  try { const l = pastTheDoor('www.source.test'); assert.deepEqual(l.map((x) => [x.file, x.live]), [['stardust/tools/a.mjs', true], ['stardust/tools/b.mjs', true], ['stardust/tools/far.mjs', true], ['stardust/tools/shot.mjs', false]]); const [r, h, ...more] = doorLines(l); assert.match(r, /^REPAIR own scripts that load the live site .*a\.mjs, stardust\/tools\/b\.mjs, stardust\/tools\/far\.mjs\. .*openBrowser/); assert.match(h, /^own scripts .*shot\.mjs/); assert.equal(more.length, 0); assert.deepEqual(doorLines([]), []); } finally { process.chdir(was); }
});
one.close(); two.close(); one.closeAllConnections(); two.closeAllConnections(); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); console.log(`${ok} ok, ${bad} failed`); process.exitCode = bad ? 1 : 0;
