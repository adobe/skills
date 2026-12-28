#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/**
 * The cookie step (live-session.mjs acceptConsent) with a real Chrome: it presses what answers a cookie question and nothing else, also when it
 * runs again after the banner is gone, and says what it pressed in vain.
 *   node test/consent.test.mjs
 */
import assert from 'node:assert/strict';
import { launchLiveBrowser, acceptConsent } from '../live-session.mjs';
import { loadPlaywright } from '../browser.mjs';

const pw = await loadPlaywright().catch(() => null);
if (!pw) { console.log('skip  consent (playwright is not installed)'); process.exit(0); }
const browser = await launchLiveBrowser(pw.chromium); const page = await browser.newPage(); let failed = 0;
const LOOK = 'button{display:block;font:16px/24px sans-serif} .bar{position:fixed;left:0;right:0;bottom:0;background:#fff} .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}';
/** What is pressed on a page when the step runs twice: [labels], and what it says. A button in .bar takes the bar away. */
async function pressed(body, times = 2) {
  await page.setContent(`<!doctype html><html><head><title>x</title><style>${LOOK}</style></head><body>${body}</body></html>`);
  await page.evaluate(() => { window.hit = []; document.addEventListener('click', (e) => { const b = e.composedPath().find((n) => n.tagName === 'BUTTON'); if (!b) return; window.hit.push(b.textContent.replace(/\s+/g, ' ').trim()); if (!b.dataset.stays) b.closest('.bar')?.remove(); }); });
  const says = []; const error = console.error; console.error = (l) => says.push(l);
  try { for (let i = 0; i < times; i += 1) await acceptConsent(page, undefined, { settleMs: 0, saveState: false }); } finally { console.error = error; }
  return { hit: await page.evaluate(() => window.hit), says };
}
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${String(e.message).split('\n').slice(0, 12).join('\n  ')}`); } };
const only = async (body, ...labels) => { const r = await pressed(body); assert.deepEqual(r.hit, labels); assert.deepEqual(r.says, []); };
const bar = (...buttons) => `<div class="bar"><p>We use cookies on this site.</p>${buttons.map((b) => (b.startsWith('<') ? b : `<button>${b}</button>`)).join('')}</div>`;
const CARD = '<main><h1>Pay</h1><button aria-expanded="false">Accept and optimise payments, online and in person</button></main>';

await check('a card that begins with "Accept" is never pressed: not beside the banner, not after it, not alone', async () => {
  await only(`${CARD}${bar('Manage', 'Accept all')}`, 'Accept all'); await only(CARD);
  await only('<section><h2>Payments</h2><button>Accept payments</button><p>Your privacy matters.</p></section>'); await only('<header class="bar"><nav><button>Accept payments</button><button>Privacy</button></nav></header>');
});
await check('a bare "Accept" is, and never "Accept only necessary" that stands before it', async () => { await only(bar('Accept only necessary', 'Accept'), 'Accept'); await only(bar('Continuer sans accepter', 'Tout accepter'), 'Tout accepter'); });
await check('the only button there is accepts less: it takes the banner away', () => only(bar('Accept only necessary'), 'Accept only necessary'));
await check('the button of a form, a question of an FAQ and a link to a page about it are not', async () => {
  await only('<form class="bar"><p>Read our privacy policy.</p><input type="email"><button type="button">I agree to the terms</button></form>'); await only('<form><input name="q"><button type="button">I agree to the terms</button></form>');
  await only('<section><button>Do you still accept cookies in the café?</button><button aria-expanded="false">How we accept cookies</button></section>'); await only('<footer><a href="#x" data-testid="accept-the-card">Merchants</a></footer>');
});
await check('labels as banners have them: case, a line break, an icon, text for screen readers, other languages, longer ones', async () => {
  for (const l of ['ACCEPT ALL COOKIES', 'Accept<br>all', '<svg width="9" height="9"><title>Tick</title></svg> Accept', '✓ Accept & close', 'Accept <span class="sr">and read more about our partners in a new window</span>', 'OK, accept all', 'Yes, I agree', 'Accept all optional cookies', 'Accept Recommended Settings', 'Alle cookies accepteren', 'Accepter alle', 'Acceptera alla cookies']) {
    const r = await pressed(`<main><h1>x</h1></main><div class="bar"><button>${l}</button></div>`); assert.equal(r.hit.length, 1, `${l}: ${JSON.stringify(r.hit)}`); // nothing around it says what it is about
  }
  for (const l of ['Accept and visit the shop', 'Save my choice and accept', 'I agree with this']) assert.equal((await pressed(bar(l))).hit.length, 1, l);
  assert.equal((await pressed('<div class="bar" id="cookie-note"><button data-testid="accept-btn">Zustimmen</button></div>')).hit.length, 1);
  assert.equal((await pressed('<div id="cookie-note"><p>Short note in the page.</p><button class="x">Accept and go on reading</button></div>', 1)).hit.length > 0, true);
});
await check('inside an open shadow root', async () => {
  await page.setContent('<main><h1>x</h1></main><cookie-note></cookie-note>');
  await page.evaluate(() => { const h = document.querySelector('cookie-note'); h.attachShadow({ mode: 'open' }).innerHTML = '<p>Hello.</p><button>Accept and go on</button>'; h.shadowRoot.querySelector('button').onclick = () => h.remove(); });
  assert.ok(await acceptConsent(page, undefined, { settleMs: 0, saveState: false })); assert.equal(await page.locator('cookie-note').count(), 0);
});
await check('pressed and still there: said with its label, no answer credited', async () => {
  const r = await pressed('<div><button data-stays="1">Accept</button></div>', 1); assert.ok(r.hit.length > 0); assert.equal(r.says.length, 1); assert.match(r.says[0], /cookie step: pressed "Accept" and it did not go away/);
});
await browser.close(); console.log(failed ? `\nconsent: ${failed} check(s) failed` : '\nconsent: all checks passed'); process.exit(failed ? 1 : 0);
