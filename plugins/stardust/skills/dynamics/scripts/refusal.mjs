/* eslint-disable no-await-in-loop, no-restricted-syntax, max-len, object-curly-newline */
/**
 * skills/dynamics/scripts/refusal.mjs — an outside player that takes this machine for a robot ("Sign in to confirm you're not a bot"). It says nothing
 * about our page, so the same player is started on the source's page in the same session: only the same refusal there proves that nobody can fix it
 * here, and a person has to press play once. For dynamics-check's video-plays.
 */
import { consentAnswer, goto, liveLock } from './lib.mjs';
import { whenReady } from './press.mjs';

const settle = (ms) => new Promise((r) => { setTimeout(r, ms); });
/** Asks until there is an answer, at most `ms`. */
const until = async (ms, ask) => { const end = Date.now() + ms; for (;;) { const r = await ask(); if (r || Date.now() > end) return r; await settle(300); } };
const ROBOT = /[^.\n]*(not a (ro)?bot\b|are you a (ro)?bot\b|unusual traffic|automated (queries|requests|traffic)|verify (that )?you(['’]re| are) (a )?human)[^.\n]*/i;
/** The words of a refusal in a text, or null. Pure. */
export const refusalIn = (text) => { const m = ROBOT.exec(String(text || '').replace(/[ \t]+/g, ' ')); return m ? m[0].trim().slice(0, 120) : null; };
/** One player, however it is embedded: www. and -nocookie are the same service. Pure. */
export const playerOf = (src, base) => { try { const u = new URL(src, base); return /^http/.test(u.protocol) ? u.host.replace(/^www\./, '').replace('-nocookie.', '.') + u.pathname.replace(/\/$/, '') : null; } catch { return null; } };

const textOf = (frame) => frame.evaluate(() => document.body?.innerText || '').catch(() => '');
/** The first player of `selector` on this page that refuses the machine → { player, words }, or null. */
export async function refusedPlayer(page, selector) {
  for (const el of await page.locator(selector).elementHandles()) {
    const frame = await el.contentFrame().catch(() => null); const words = frame && refusalIn(await textOf(frame)); if (words) return { player: playerOf(frame.url()), words };
  }
  return null;
}
/** The players of `selector`, and the block they stand in: the frame's own, or that of what was pressed when they open elsewhere → { block, players }. */
export async function playersOf(page, selector, trigger = null) {
  const players = (await Promise.all((await page.locator(selector).elementHandles()).map(async (el) => playerOf((await el.contentFrame().catch(() => null))?.url())))).filter(Boolean);
  const blockAt = async (s) => page.locator(s).first().evaluate((el) => el.closest('[data-block-name]')?.dataset.blockName || null, null, { timeout: 1000 }).catch(() => null);
  return { players, block: await blockAt(selector) || (trigger && await blockAt(trigger)) || null };
}
/** Starts `player` on the source's page. open = what has to be pressed there first, in order. → { words } refused too, { plays: true }, or { why } it could not be said. */
export async function onSource(ctx, url, player, open = []) {
  const page = await ctx.newPage();
  try {
    await goto(page, url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const find = async () => { for (const el of await page.locator('iframe').elementHandles()) if (playerOf(await el.getAttribute('src'), page.url()) === player) return el; return null; };
    let el = await until(4000, find); const { lockChanges, mayPress } = await liveLock(); const answered = await consentAnswer(page); await lockChanges(page);
    for (const s of el ? [] : [open].flat()) {
      const at = page.locator(s).first(); if (answered && !await at.isVisible().catch(() => false)) continue; // the cookie question's own button, pressed already
      await at.waitFor({ state: 'visible', timeout: 8000 }); const may = await mayPress(at); if (!may.ok) return { why: `${s} is not pressed on ${url}: ${may.why}` };
      await at.click({ timeout: 8000 }); el = await until(2500, find); if (el) break;
    }
    if (!el) return { why: `${player} is not on ${url} as it loads: name what opens it there in sourceTrigger` };
    await el.scrollIntoViewIfNeeded().catch(() => {}); const frame = await until(3000, () => el.contentFrame()); if (!frame) return { why: `${player} did not load on ${url}` };
    const time = () => frame.evaluate(() => { const v = document.querySelector('video'); return v && !v.paused ? v.currentTime : null; }).catch(() => null);
    const plays = async () => { const a = await time(); await settle(800); return a !== null && await time() > a; };
    for (const press of [async () => {}, async () => { await whenReady(el); await el.click({ timeout: 5000 }); }, async () => { const b = await frame.evaluateHandle(() => document.querySelector('button[class*="play" i], button[aria-label*="play" i]') || document.querySelector('video') || document.body); if ((await mayPress(b)).ok) await b.evaluate((x) => x.click()); }]) {
      await press().catch(() => {}); const said = await until(3500, async () => { const words = refusalIn(await textOf(frame)); return words ? { words } : await plays() && { plays: true }; }); if (said) return said;
    }
    return { why: `${player} neither played on ${url} nor said why` };
  } catch (e) { return { why: `${url} could not be looked at: ${String(e.message).split('\n')[0].slice(0, 120)}` }; } finally { await page.close().catch(() => {}); }
}
