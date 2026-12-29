/**
 * dynamics/press.mjs — before a feature check presses something on OUR page: the cookie question that lies over it is answered, as the page check does, and what
 * else lies there is named. A control of a form is found inside it whether the list writes its selector in full or not. Never used on the source's page.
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
