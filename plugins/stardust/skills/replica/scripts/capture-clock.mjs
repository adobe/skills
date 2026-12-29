/* eslint-disable max-len */
/**
 * skills/replica/scripts/capture-clock.mjs — a page that follows the hour, seen at the hour of the frozen live picture.
 *
 * Some pages show the visitor's time of day, or a list by date. The live page is frozen once and our page is compared with it hours later: a faithful
 * copy would show another state, and fail. So a capture stores when its page was opened, and where (`clock` in baseline.json: { at, zone }), and our
 * page, and a second look at the live page, are opened with `Date` set to that moment. It runs on from there. Nothing else is changed: no timer, no
 * animation, no `Intl` without a date, no server. Only in documents of the page's own origin: a film player or a sign-in in a frame keeps the time of now.
 * Known limit: a copy that is wrong only at another hour is not seen.
 */
export const clockNow = () => ({ at: new Date().toISOString(), zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
/** `<moment>@<time zone>`, as an argument. Pure. */
export const clockArg = (c) => (c && c.at ? `${c.at}@${c.zone || 'UTC'}` : null);
/** → { at, zone }, or null when it is none. Pure. */
export function clockOf(arg) {
  const [at, zone = 'UTC'] = String(arg || '').split('@'); if (!/^\d{4}-\d\d-\d\dT/.test(at) || !Number.isFinite(Date.parse(at))) return null;
  try { new Intl.DateTimeFormat('en', { timeZone: zone }); } catch { return null; }
  return { at, zone };
}
/** For a browser context: the time zone, when it is not the one of this machine. */
export const clockZone = (c) => (c && c.zone !== clockNow().zone ? { timezoneId: c.zone } : {});
function setClock(off, origin) {
  if (window.location.origin !== origin) return; const Real = Date; const now = () => Real.now() + off;
  const Shifted = new Proxy(Real, {
    construct: (t, args, as) => Reflect.construct(t, args.length ? args : [now()], as === Shifted ? t : as),
    apply: () => new Real(now()).toString(),
    get: (t, k) => (k === 'now' ? now : Reflect.get(t, k)),
  });
  Real.prototype.constructor = Shifted; window.Date = Shifted;
}
/** The script for a page of `url`; '' without a clock. It goes before every other script that reads the time. */
export const clockScript = (c, url) => (c ? `(${setClock})(${Date.parse(c.at) - Date.now()}, ${JSON.stringify(new URL(url).origin)});` : '');

// ── What turns by itself on the live page (stitch-shot.mjs § Timer hold: timers.turns [{ every, at, y, by?, small? }]) ──
/** A record in which a chain of timeouts was caught after its first link, and nobody looked whether it had moved something: a slider may stand on its second slide. Pure. */
export const untried = (t) => !!(t && t.chains && !t.turns);
/**
 * Does our page set a clock for what turns on the live page? `turns` = the live record's, `ours` = the timers of our picture. A timer of that delay does.
 * Another long timer, an animation, a loop of frames or of short timers may: nobody can tell from here, so it is named and fails nothing. → { still } | { unsure } | null. A small part that turns fails nothing. Pure.
 */
export function turning(turns, ours) {
  if (!turns.length || !ours || !Number.isInteger(ours.first)) return null; const left = turns.filter((t) => ![...ours.delays, ...(ours.ends || [])].includes(t.every)); if (!left.length || (ours.first && !left.some((t) => t.by))) return null;
  const t = left.find((x) => !x.small) || left[0]; const live = `${t.at} at y ${t.y} turns by itself every ${t.every / 1000} s on the live page`;
  return t.small ? { unsure: `${live}, a small part of it only: look whether ours does` } : ours.held || ours.other ? { unsure: `${live}: look whether ours does, the check cannot tell` } : { still: `${live}, ours never does` };
}
/** The line of a page for what the check could not tell, once. Pure. */
export const turnRepairs = (widths = {}) => Object.values(widths).map((x) => x.unsure).filter(Boolean).slice(0, 1);
