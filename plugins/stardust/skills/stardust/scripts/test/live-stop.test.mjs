// A page that is nothing but a CAPTCHA, and what follows from it: known by its kind on made-up block pages of several sorts and
// under any status, never on a small page of a site (a contact form or a sign-in with a CAPTCHA, a page with few links, an
// invisible CAPTCHA's notice); nothing of it pressed; and no load of that site any more, in this process and in others.
// No request leaves the machine: every page is answered by the test. Run: node plugins/stardust/skills/stardust/scripts/test/live-stop.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.STARDUST_LIVE_PACE_MS = '0'; process.env.STARDUST_LIVE_STATE = '0';
const S = await import('../live-session.mjs'); const { openBrowser } = await import('../browser.mjs');
const cwd = mkdtempSync(join(tmpdir(), 'live-stop-')); mkdirSync(join(cwd, 'stardust')); process.chdir(cwd);
let failed = 0; const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${String(e.message).slice(0, 900)}`); } };
const said = []; console.error = (...a) => said.push(a.join(' '));

const PIC = (alt, id = '') => `<img ${id && `id="${id}"`} alt="${alt}" width="220" height="120" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E">`;
const doc = (title, body) => `<!doctype html><html lang="en"><head><title>${title}</title></head><body>${body}</body></html>`;
const NAV = Array.from({ length: 12 }, (_, i) => `<a href="/part-${i}">Part ${i}</a> `).join('');
const FRAME = (src, more = '') => `<iframe src="${src}" width="304" height="78" ${more}></iframe>`;
const BLOCKED = {
  picture: doc('Client Challenge', `<main><p id="captchaTitle">Enter the characters seen in the image below:</p>${PIC('CAPTCHA image challenge', 'captchaImage')}<div role="group" aria-label="Audio CAPTCHA controls"><img role="button" id="audioButton" width="24" height="24" alt="Play audio CAPTCHA" src="data:," onclick="fetch('/pressed')"><a id="audioDownload" tabindex="0" onclick="fetch('/pressed')">Download audio CAPTCHA</a></div><form><label for="a">Answer</label><input id="a" name="answer" type="text" required><button>Submit</button></form></main>`),
  bare: doc('', `${PIC('Type the characters you see')}<input name="q"><button>Go</button>`),
  words: doc('Hold on', '<h1>One more step</h1><p>Please confirm that you are human before you go on.</p><button>Verify</button>'),
  tick: doc('shop.example', `<p>To continue, tick the box.</p>${FRAME('https://www.google.com/recaptcha/api2/anchor?ar=1&size=normal')}`),
  other: doc('shop.example', FRAME('https://newassets.hcaptcha.com/captcha/v1/x/static/hcaptcha.html')),
  slider: doc('Robot check', '<div style="width:300px;height:40px">Slide to verify</div>'),
  traffic: doc('Sorry', '<p>Our systems have detected unusual traffic from your network. Reference: 11.22.33.44</p>'),
  german: doc('Prüfung', '<p>Bitte bestätigen Sie, dass Sie kein Roboter sind.</p><input type="checkbox"><button>Weiter</button>'),
};
const PAGES = {
  form: doc('Contact', `<h1>Contact us</h1><form><input name="name"><input type="email" name="email"><textarea name="message"></textarea>${FRAME('https://www.google.com/recaptcha/api2/anchor?size=normal')}<button>Send</button></form>`),
  signin: doc('Sign in', `<h1>Sign in</h1><form><input name="user"><input type="password" name="pw">${FRAME('https://challenges.cloudflare.com/turnstile/x')}<button>Sign in</button></form>`),
  letter: doc('Newsletter', '<h1>Newsletter</h1><form><input type="email" name="email"><button>Subscribe</button><p>This site is protected by reCAPTCHA and the Google Privacy Policy and Terms of Service apply.</p></form>'),
  badge: doc('Welcome', `<h1>Welcome</h1><p>We open at nine.</p><a href="/a">Read on</a><div class="grecaptcha-badge" style="width:256px;height:60px">${FRAME('https://www.google.com/recaptcha/api2/anchor?size=invisible')}</div>`),
  few: doc('The baobab', `<h1>Baobab</h1><p>The tree stores water in its trunk. ${'It can live for more than a thousand years. '.repeat(8)}</p>${[1, 2, 3, 4, 5, 6].map((i) => `<a href="/more-${i}">More ${i}</a>`).join('')}`),
  search: doc('Search', '<input type="search" name="q" placeholder="Enter the words you see on the label"><button>Search</button>'),
  airport: doc('Security check', `<nav>${NAV}</nav><h1>Security check</h1><p>Be there two hours before your flight.</p><h2>What you may take along</h2>`),
  notice: doc('Prize draw', '<h1>Prize draw</h1><p>One code per person.</p><input name="code"><button>Take part</button><small>Protected by hCaptcha. hCaptcha privacy and terms.</small>'),
};
const browser = await openBrowser({ mode: 'plain', launchOptions: { headless: true } }).catch((e) => { console.log(`skip  live-stop (${e.message.split('\n')[0]})`); return null; });
if (browser) {
  const asked = [];
  const open = async (answers, status = {}) => {
    const ctx = await browser.newContext(); await ctx.route('**/*', (r) => { const u = new URL(r.request().url()); asked.push(u.href); const key = Object.keys(answers).find((k) => u.host === `${k}.example` || u.host === `www.${k}.example`); if (key && u.pathname === '/') return r.fulfill({ status: status[key] || 200, contentType: 'text/html; charset=utf-8', body: answers[key] }); return r.fulfill({ status: 200, contentType: 'text/html', body: '<p>ok</p>' }); });
    return ctx.newPage();
  };
  const go = (page, k, how = {}) => S.gotoLive(page, `https://${k}.example/`, { settleMs: 0, source: true, ...how }).then(() => null, (e) => e);
  const file = (k) => join('stardust', 'replica', 'live-stopped', `${k}.example.json`);

  const page = await open({ ...BLOCKED, ...PAGES });
  for (const k of Object.keys(BLOCKED)) await check(`block page "${k}": refused, and its site is stopped`, async () => { const e = await go(page, k); assert.equal(e?.name, 'BotChallengeError', String(e)); assert.match(e.marker, /CAPTCHA page/); const s = JSON.parse(readFileSync(file(k), 'utf8')); assert.equal(s.final, true); assert.equal(s.url, `https://${k}.example/`); });
  for (const k of Object.keys(PAGES)) await check(`a page of the site, "${k}": loaded`, async () => { assert.equal(await go(page, k), null); assert.equal(existsSync(file(k)), false); });

  await check('a stopped site is not asked again: not by its www address, not with a headed window, not by another process', async () => {
    const before = asked.length; const e = await go(page, 'www.picture', { solveWindow: true }); assert.equal(e?.name, 'BotChallengeError'); assert.match(e.message, /Nothing of that site is loaded any more/); assert.equal(asked.length, before);
    await assert.rejects(S.runLiveNavigation(page, 'https://picture.example/next', () => { throw new Error('asked'); }), /Nothing of that site/);
    const lib = fileURLToPath(new URL('../lib/live-stop.mjs', import.meta.url)); assert.equal(execFileSync(process.execPath, ['--input-type=module', '-e', `const m = await import(${JSON.stringify(lib)}); try { m.refuseStopped('https://picture.example/x'); console.log('asked'); } catch (e) { console.log(e.name); }`], { cwd, encoding: 'utf8' }).trim(), 'BotChallengeError');
  });
  await check('it is said in one line, once for a site', () => { const lines = said.filter((l) => l.includes('STOPPED: picture.example')); assert.equal(lines.length, 1); assert.equal(lines[0].split('\n').length, 1); });
  await check('under a 403 and a 429 as well, also where the error status would only be measured', async () => { const p = await open({ s403: BLOCKED.picture, s429: BLOCKED.words }, { s403: 403, s429: 429 }); for (const k of ['s403', 's429']) { const e = await go(p, k, { httpError: 'measure' }); assert.equal(e?.name, 'BotChallengeError'); assert.equal(existsSync(file(k)), true); } });
  await check('a plain 403 of one page stops nothing', async () => { const p = await open({ plain403: doc('Forbidden', '<h1>Forbidden</h1>') }, { plain403: 403 }); assert.equal((await go(p, 'plain403'))?.name, 'LiveHTTPError'); assert.equal(existsSync(file('plain403')), false); });
  await check('a header that asks for a CAPTCHA ends all loads, one that asks for a challenge the headless ones', async () => {
    const ctx = await browser.newContext(); await ctx.route('**/*', (r) => r.fulfill({ status: 202, headers: { 'x-amzn-waf-action': r.request().url().includes('wafc') ? 'captcha' : 'challenge' }, contentType: 'text/html', body: '' })); const p = await ctx.newPage();
    for (const [k, final] of [['wafc', true], ['wafj', false]]) { assert.equal((await go(p, k))?.name, 'BotChallengeError'); assert.equal(JSON.parse(readFileSync(file(k), 'utf8')).final, final); }
  });
  await check('a headed window does not load a CAPTCHA again to see whether it goes away', async () => { const p = await open({ headed: BLOCKED.picture }); await go(p, 'headed', { solveWindow: true }); assert.equal(asked.filter((u) => u.startsWith('https://headed.example')).length, 1); });
  await check('a page that lets a browser through by itself ends the headless loads, the headed tier may still ask', async () => {
    const p = await open({ passes: doc('Just a moment...', `<p>Verifying you are human.</p>${FRAME('https://challenges.cloudflare.com/x')}`) }); assert.match((await go(p, 'passes')).marker, /Just a moment/); assert.equal(JSON.parse(readFileSync(file('passes'), 'utf8')).final, false);
    const n = () => asked.filter((u) => u.startsWith('https://passes.example')).length; const before = n(); assert.match((await go(p, 'passes')).message, /except with --headed/); assert.equal(n(), before); S.liveStopped('https://passes.example/'); await S.runLiveNavigation(p, 'https://passes.example/', () => p.goto('https://passes.example/')); assert.equal(n(), before + 1);
  });
  await check('one that a script writes after the load is seen before anything is pressed', async () => {
    const p = await open({ late: doc('', `<script>setTimeout(() => { document.body.innerHTML = ${JSON.stringify(BLOCKED.picture.match(/<main>.*<\/main>/)[0])}; }, 300)</script>`) }); assert.equal(await go(p, 'late'), null); await p.waitForTimeout(600);
    await assert.rejects(S.dismissOverlays(p, { extra: ['#audioButton', '#audioDownload'], lateWindowMs: 0 }), /Nothing of that site is loaded/); assert.equal(asked.some((u) => u.includes('/pressed')), false);
  });
  await check('a page that was open meanwhile asks the site for nothing more', async () => {
    const p = await open({ beside: PAGES.few }); assert.equal(await go(p, 'beside'), null); mkdirSync(join('stardust', 'replica', 'live-stopped'), { recursive: true }); writeFileSync(file('beside'), JSON.stringify({ at: 'now', url: 'https://beside.example/x', marker: 'CAPTCHA page', final: true }));
    await p.waitForTimeout(1500); assert.equal(await p.evaluate(() => navigator.onLine), false); await assert.rejects(S.refuseBlockPage(p, 'https://beside.example/'), /STOPPED: beside\.example/);
  });
  await check('a person lifts the stop by removing the file', async () => { rmSync(file('beside')); const p = await open({ beside: PAGES.few }); assert.equal(await go(p, 'beside'), null); });
  await check('a stop that cannot be read is a stop', () => { writeFileSync(file('torn'), '{'); assert.equal(S.liveStopped('https://torn.example/').final, true); });
  await check('our own page is never stopped', async () => { const ctx = await browser.newContext(); await ctx.route('**/*', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: BLOCKED.picture })); const p = await ctx.newPage(); await S.gotoLive(p, 'https://main--site--org.aem.page/', { settleMs: 0 }).catch(() => {}); assert.equal(existsSync(join('stardust', 'replica', 'live-stopped', `${encodeURIComponent('main--site--org.aem.page')}.json`)), false); });
  await browser.close();
}
const L = await import('../lib/live-stop.mjs'); process.env.STARDUST_ONE_RETRY = '1';
/** What a run does with a site that refuses: the one retry of a page that answered. → the phase after it */
const retry = (at, gives = true) => { const token = L.retryLive(at); process.env.STARDUST_LIVE_RETRY = token; if (gives) L.answeredLive(`${at}home`); else L.refusedLive(`${at}home`, 'HTTP 403', { own: true }); delete process.env.STARDUST_LIVE_RETRY; return L.retryOver(at); };
await check('a plain 403 belongs to its page once another page is given; the sixth such page ends all loads, however many others were given between them', () => {
  const at = 'https://own.example/'; L.answeredLive(`${at}home`); assert.equal(L.answeredPage(`${at}x`), `${at}home`);
  for (let i = 1; i < L.OWN_MAX; i += 1) { assert.equal(L.refusedLive(`${at}p${i}?a=1`, 'HTTP 403', { own: true }).phase, 'refused'); assert.equal(L.liveStopped(at).phase, 'refused', 'all loads stop'); assert.equal(L.barredPages().length, i - 1, 'not before another page was given'); assert.equal(retry(at), 'slow'); assert.equal(L.liveStopped(at), null); L.answeredLive(`${at}q${i}`); }
  assert.deepEqual(L.barredPages().map((r) => r.url), [1, 2, 3, 4, 5].map((i) => `${at}p${i}`)); assert.equal(L.refusedLive(`${at}p6`, 'HTTP 403', { own: true }).phase, 'ended'); assert.equal(L.liveEnded(at).phase, 'ended'); assert.equal(L.retryLive(at), null);
});
await check('two different pages in a row end them; a page given between them does not count them as a row', () => {
  const at = 'https://row.example/'; const no = (p) => L.refusedLive(at + p, 'HTTP 403', { own: true }).phase; assert.equal(no('a'), 'refused'); retry(at); L.answeredLive(`${at}b`); assert.equal(no('c'), 'refused'); retry(at); assert.equal(no('d'), 'ended');
});
await check('a wall once, and again at any later time: the end; refused at the retry: the end; what is refused while the loads are being stopped is one event', () => {
  const at = 'https://wall.example/'; assert.equal(L.refusedLive(`${at}a`, 'HTTP 429').phase, 'refused'); assert.equal(L.refusedLive(`${at}b`, 'HTTP 429').phase, 'refused'); assert.equal(retry(at), 'slow'); for (const p of 'abcdef') L.answeredLive(at + p); assert.deepEqual(L.livePhase(at).pages, []); assert.equal(L.refusedLive(`${at}g`, 'HTTP 429').phase, 'ended');
  const no = 'https://shut.example/'; L.refusedLive(`${no}a`, 'HTTP 403', { own: true }); assert.equal(retry(no, false), 'ended'); assert.equal(L.barredPages().some((r) => r.url.startsWith(no)), false);
});
delete process.env.STARDUST_ONE_RETRY;
process.chdir(tmpdir()); rmSync(cwd, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
