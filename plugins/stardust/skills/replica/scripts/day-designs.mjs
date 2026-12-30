/* eslint-disable max-len, no-await-in-loop, no-restricted-syntax, no-continue */
/* global document, getComputedStyle, CSSStyleSheet */
/**
 * skills/replica/scripts/day-designs.mjs — a place of ours that follows the visitor's clock, looked at once at every hour of a day.
 * The live page is frozen at one hour and ours is compared at that hour (capture-clock.mjs): what ours shows there at the others no picture tells. So where the live page keeps several
 * designs in one place (designs.mjs) and our own code reads the hour, our page is opened at each hour, and two things are asked that need no live picture: as many of
 * our designs are seen there at every hour, and not the same at all of them. No live load. What the live page shows at those hours stays unknown. It is a line and fails nothing.
 * A library for check-once.mjs. No CLI.
 */
import { clockNow } from './capture-clock.mjs';

const HOURS = 24; const SETTLE_MS = 600; const STEP_MS = 150; const LIMIT_MS = 8000; const AT_ONCE = 3;
/** Which of these files read the hour: [{ file, block }], block = its name, or null for code of the whole page. files = [{ file, text }]. Pure. */
export const readsHour = (files) => files.filter(({ file, text }) => /\.m?js$/.test(file) && /\bget(UTC)?Hours\b|\bhour(Cycle|12)?\s*:/.test(text)).map(({ file }) => ({ file, block: (/^blocks\/([^/]+)\//.exec(file) || [])[1] || null }));
/** The moment at which it is `h`:30 where the frozen page was opened, on that day. Pure. */
export function atHour(clock, h) {
  const c = clock && clock.at ? clock : clockNow(); const t = Date.parse(c.at); const part = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: c.zone || 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(t).map((p) => [p.type, Number(p.value)]));
  return { at: new Date(t + ((h - part.hour) * 60 + 30 - part.minute) * 60000).toISOString(), zone: c.zone || 'UTC' };
}
/**
 * Runs IN THE PAGE of ours: what stands at each of these places, { box, n, blocks } → [{ seen: [{ name, by }], of, look, own }]. of = our designs that lie on each other there, 0 = one box, whose
 * colours change at most; look = the same text while the same is shown; fades = one of them is on its way in or out, which on a busy machine can stand at its start for a second; own = a block that reads the hour is part of it. `why`: by = our rule that shows a design, found by taking it away.
 */
export function placesAtHour({ places, why }) {
  const name = (e) => `${e.localName}${e.id ? `#${e.id}` : ''}${[...e.classList].slice(0, 2).map((c) => `.${c}`).join('')}`; const drawn = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const rect = (e) => { const b = e.getBoundingClientRect(); return [b.left + window.scrollX, b.top + window.scrollY, b.width, b.height]; }; const big = (b) => b[2] >= 60 && b[3] >= 40;
  const shared = ([x, y, w, h], [u, v, p, q]) => (Math.max(0, Math.min(x + w, u + p) - Math.max(x, u)) * Math.max(0, Math.min(y + h, v + q) - Math.max(y, v))) / Math.max(1, Math.min(w * h, p * q));
  const all = [...document.body.querySelectorAll('*')]; const out = (e) => /^(absolute|fixed)$/.test(getComputedStyle(e).position);
  const shownBy = (e) => {
    const kinds = { opacity: (c) => Number(c.opacity) === 0, visibility: (c) => c.visibility !== 'visible', display: (c) => c.display === 'none' }; const still = new CSSStyleSheet(); still.replaceSync('*{transition:none!important}'); document.adoptedStyleSheets = [...document.adoptedStyleSheets, still];
    const walk = (rules, file) => { for (const r of rules) { if (r.style && r.selectorText && e.matches(r.selectorText)) for (const [k, gone] of Object.entries(kinds)) { const v = r.style.getPropertyValue(k); if (!v) continue; const p = r.style.getPropertyPriority(k); r.style.removeProperty(k); const hides = gone(getComputedStyle(e)); r.style.setProperty(k, v, p); if (hides) return `"${k}: ${v}" of "${r.selectorText.replace(/\s+/g, ' ').slice(0, 120)}" in ${file}`; } if (r.cssRules && r.cssRules.length) { const x = walk(r.cssRules, file); if (x) return x; } } return null; };
    for (const s of document.styleSheets) { let rules; try { rules = s.cssRules; } catch { continue; } const x = walk(rules, s.href ? decodeURIComponent(new URL(s.href).pathname.slice(1)) : 'a style element'); if (x) return x; } return null;
  };
  return places.map(({ box, n, blocks }) => {
    // ours are built otherwise than theirs: the children of one element that lie on each other at this place, out of the text's flow, and those that take no room now
    const groups = [...new Set(all.map((e) => e.parentElement))].map((p) => { const kids = [...p.children].filter((e) => !/^(script|style|template|br)$/.test(e.localName)); const on = kids.filter((e) => out(e) && big(rect(e)) && shared(rect(e), box) >= 0.5); if (!on.length) return null; const list = kids.filter((e) => on.includes(e) || getComputedStyle(e).display === 'none').filter((e) => !on.includes(e) || shared(rect(e), rect(on[0])) >= 0.5); return list.length > 1 ? list : null; }).filter(Boolean);
    const list = groups.sort((a, b) => Math.abs(a.length - n) - Math.abs(b.length - n))[0] || []; const seen = list.filter(drawn);
    const covers = all.filter((e) => shared(rect(e), box) >= 0.5 && rect(e)[2] * rect(e)[3] >= 0.4 * box[2] * box[3]);
    const paint = (e) => { const c = getComputedStyle(e); return `${name(e)} ${c.opacity} ${c.visibility} ${c.backgroundColor} ${c.backgroundImage}`; };
    const fades = list.some((e) => e.getAnimations().some((a) => (a.pending || a.playState === 'running') && Number.isFinite(a.effect?.getComputedTiming().endTime)));
    return { of: list.length, fades, seen: seen.map((e) => ({ name: name(e), by: why && seen.length > 1 ? shownBy(e) : null })), look: [...new Set([...list, ...covers])].map(paint).join('\n'), own: blocks.some((b) => [...document.querySelectorAll(`.${CSS.escape(b)}`)].some((e) => shared(rect(e.closest('.section') || e), box) >= 0.5)) };
  });
}
const built = () => document.readyState === 'complete' && ![...document.querySelectorAll('[data-block-status]')].some((e) => e.dataset.blockStatus !== 'loaded');
/** Opens ours at every hour. open(clock) → a page that has been taken to our address. places = placesOf of the frozen page. → [hour: placesAtHour's answer, or null where it did not open] */
export async function lookAllDay(open, places, blocks, clock, alive = () => {}) {
  const out = Array(HOURS).fill(null); const todo = [...Array(HOURS).keys()]; const ask = { places: places.map(({ box, n }) => ({ box, n, blocks })) };
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (todo.length) {
      const h = todo.shift(); alive(); let page = null;
      try {
        page = await open(atHour(clock, h)); const end = Date.now() + LIMIT_MS; let was = ''; let since = 0; // one that fades into the next is both for a moment
        while (Date.now() < end) { const ready = await page.evaluate(built); const seen = await page.evaluate(placesAtHour, { ...ask, why: false }); const now = JSON.stringify(seen); if (!ready || now !== was || seen.some((p) => p.fades)) { was = now; since = Date.now(); } else if (Date.now() - since >= SETTLE_MS) break; await page.waitForTimeout(STEP_MS); }
        out[h] = await page.evaluate(placesAtHour, { ...ask, why: true });
      } catch { out[h] = null; } finally { if (page) await page.context().close().catch(() => {}); }
    }
  }));
  return out;
}
/** [5, 6, 7, 20] → "5:00 to 8:00 and 20:00 to 21:00"; over midnight in one. Pure. */
export function hoursText(list) {
  const on = new Set(list); if (on.size === HOURS) return 'every hour'; const spans = []; for (const h of [...on].sort((a, b) => a - b)) if (!on.has((h + HOURS - 1) % HOURS)) { let e = h; while (on.has((e + 1) % HOURS)) e = (e + 1) % HOURS; spans.push(`${h}:00 to ${(e + 1) % HOURS}:00`); }
  return spans.join(' and ');
}
/**
 * The lines of a page. day = lookAllDay's answer. A design more or less than at the other hours is said with its hours and with the one that stays: the one seen at the most hours, with the rule that shows it. The number
 * that is right is the smallest that is ever seen: something that lies there all day long is always one of them. Pure.
 */
export function dayLines(day, places, code) {
  const from = code.map((c) => c.file).join(', ');
  return places.flatMap((p, i) => {
    const at = day.map((d, h) => (d ? { h, ...d[i] } : null)).filter(Boolean); if (at.length < HOURS / 2) return []; const where = `${p.n} designs stand in one place on the live page, one is seen: ${p.name} at ${p.box[0]},${p.box[1]}`; const changes = new Set(at.map((x) => x.look)).size > 1;
    if (!changes) return at.some((x) => x.own) ? [`${where}. Our code reads the hour (${from}), and ours looks the same there at every hour. It fails nothing`] : [];
    const counts = at.map((x) => x.seen.length); if (!at.some((x) => x.of > 1)) return []; const right = Math.min(...counts.filter(Boolean)); const none = at.filter((x) => !x.seen.length).map((x) => x.h); const many = at.filter((x) => x.seen.length > right);
    const hours = new Map(); for (const x of at) for (const s of x.seen) hours.set(s.name, (hours.get(s.name) || 0) + 1);
    const out = []; if (none.length) out.push(`none of ours is seen from ${hoursText(none)}`);
    if (many.length) { const [stays] = many.flatMap((x) => x.seen).sort((a, b) => hours.get(b.name) - hours.get(a.name)); const [x] = many; out.push(`${x.seen.length} of ours are seen on each other from ${hoursText(many.map((m) => m.h))} (at ${x.h}:30 ${x.seen.map((s) => s.name).join(' and ')}). ${stays.name} stays${stays.by ? `: ${stays.by} shows it` : ''}`); }
    return out.length ? [`${where}. Ours follows the clock (${from}), and ${out.join('; ')}. The picture shows one hour only, so it fails nothing: let exactly one be seen at every hour`] : [];
  });
}
/** The lines of a page for the summary, each once. Pure. */
export const dayRepairs = (widths = {}) => [...new Set(Object.values(widths).flatMap((r) => r.day || []))];
