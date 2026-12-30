/**
 * dynamics/press.mjs — before a feature check presses something on OUR page: the cookie question that lies over it is answered, as the page check does, and what
 * else lies there is named. A control of a form is found inside it whether the list writes its selector in full or not. On the source's page only whenReady is used.
 */
import { consentAnswer } from './lib.mjs';

const TRY_MS = 2500; // the driver tries again until then: what only fades out is no cover
/** What catches the press, from the driver's message: its opening tag, the box and not its inner part. '' = nothing does. Pure. */
export function coverOf(message) {
  const line = String(message || '').split('\n').filter((l) => /intercepts pointer events/.test(l)).pop(); if (!line) return '';
  const tag = / from (<[^>]*>)/.exec(line) || /(<[^>]*>)/.exec(line); return tag ? tag[1].replace(/\s+/g, ' ').slice(0, 160) : 'another element';
}
/** Is this check about the cookie question itself, or does it answer it in its own steps? Then nobody answers it before. Pure. */
export const asksItself = (c, f = {}) => c.type === 'consent-gate' || /cookie|consent/i.test(JSON.stringify([c, f.id, f.feature, f.class].filter(Boolean)));

const answered = new WeakSet();
/** Was the question answered for this check? Said once in its result. */
export const wasAnswered = (c) => answered.has(c);
/** Nothing is pressed here but the question's own button. The press after it is the check's: covered still, it fails, and the message says by what. */
export async function clearWay(target, c, f) {
  answered.delete(c);
  try { await target.click({ trial: true, timeout: TRY_MS }); } catch (e) { if (coverOf(e.message) && !asksItself(c, f) && await consentAnswer(target.page())) answered.add(c); }
}

const READY_MS = 8000; const STILL_MS = 1000; const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
/**
 * Before a player in a frame is pressed: many load it only when a visitor comes near, and a press before it is there, or while its box still moves, is lost. So as a
 * visitor does: go there, and wait until the frame has loaded and stood still for a second; READY_MS at most, then it is pressed all the same. No frame there = nothing to
 * wait for. target = the frame, or what holds it (a locator or an element).
 */
export async function whenReady(target, max = READY_MS) {
  const end = Date.now() + max; await target.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {}); await wait(300); let was = ''; let since = 0;
  const brief = (p, ms) => Promise.race([p.catch(() => null), wait(ms).then(() => null)]);
  while (Date.now() < end) {
    const one = target.elementHandle ? await brief(target.elementHandle({ timeout: 1000 }), 1500) : target; if (!one) return; // eslint-disable-line no-await-in-loop
    const el = await one.evaluateHandle((e) => (e.localName === 'iframe' ? e : e.querySelector('iframe'))).then((h) => h.asElement()).catch(() => null); if (!el) return; // eslint-disable-line no-await-in-loop
    const frame = await el.contentFrame().catch(() => null); const there = frame && frame.url() && frame.url() !== 'about:blank' && await brief(frame.evaluate(() => document.readyState === 'complete'), 1000); // eslint-disable-line no-await-in-loop
    const at = there ? JSON.stringify(await el.boundingBox().catch(() => null)) : ''; if (at !== was) { was = at; since = Date.now(); } else if (at && Date.now() - since >= STILL_MS) return; // eslint-disable-line no-await-in-loop
    await wait(200); // eslint-disable-line no-await-in-loop
  }
}

/**
 * The control `sel` of the form `scope`: `<scope> <sel>`, as always. Where that fits nothing, `sel` is taken as written in full, if exactly one such element stands
 * in the form. → a locator that may fit nothing
 */
export async function inForm(page, scope, sel) {
  const usual = page.locator(`${scope} ${sel}`); if (await usual.count()) return usual;
  const full = page.locator(sel).and(page.locator(`${scope} *`)); return await full.count().catch(() => 0) === 1 ? full : usual;
}
/** A field by its name, or by a selector ("#mail", "[name=mail]"). */
export async function fieldOf(page, scope, name) {
  const usual = page.locator(`${scope} [name=${JSON.stringify(name)}]`); return await usual.count() || !/^[#.[]/.test(name) ? usual : inForm(page, scope, name);
}
