#!/usr/bin/env node
/**
 * dynamics-check.mjs — stardust:dynamics Phase 5: replay the dynamic parity
 * checks against the published origin. Read-only. Flows, not presence: a check
 * passes when the user-visible flow completes (a query returns a known answer, an
 * empty submission is refused and a filled one is sent to the right address, a player
 * actually plays), never because a block rendered.
 *
 * Input: `stardust/dynamics/parity.json` (reference/parity-report.md) — per feature
 * a `checks[]` list from the closed set below. Also exported as `replay()` for the
 * qa `dynamics` check.
 *
 *   node dynamics-check.mjs --origin https://main--site--org.aem.live [--parity stardust/dynamics/parity.json]
 *        [--require-operated [--live <published host>] [--source <source site>]]
 *        [--open [--again] [--home <record of the home page>]]
 *        [--contract stardust/martech-contract.json] [--out stardust/qa] [--auth-header "token …" | --token-env SITE_TOKEN] [--headed]
 *
 * Writes (under --out, default stardust/qa):
 *   dynamics-report.md     for the owner first, then one row per replayed check (PASS/FAIL/OWNER/REPAIR, detail, third-party requests)
 *   dynamics-report.json   the same results with _provenance
 * Progress lines go to stderr. Exit 0 when nothing failed (what waits for the owner is no failure), 1 otherwise, 2 on usage or a setup error, 64 when
 * --require-operated was not started as a job of run-bg.mjs: it prints that command and does nothing (STARDUST_DIRECT=1 starts it directly).
 *
 * --open uses only the features no check has used yet or that failed (not a third time on one build, but with --again), and notes them in stardust/qa/features-used.json: no report, no answer about the build.
 * The page check (check-once.mjs) starts it by itself, beside the pages. Exit 1 when one of them does not work.
 *
 * Check types (* = required). Selectors and texts are read through open shadow roots:
 *   fetch-json     { url*, minRows?, expectKeys? }                 GET on the origin returns JSON with rows / keys
 *   dom-count      { path*, selector*, min* }                      ≥ min elements after settle
 *   click-dialog   { path*, trigger*, headingIncludes?, minWidth? } click opens a dialog; heading / width asserted; Escape closes it
 *   click-changes  { path*, trigger*, watch*, expectIncludes?, minAdded?, width? } click the visible trigger; what `watch` shows
 *                  (its visible text, children, position and state) must differ afterwards: carousel, tabs, accordion,
 *                  filter, sort, load more, menu. minAdded: at least that many more visible children (load more). Never a form's send
 *                  button: that is form-flow's
 *   --require-operated   a feature marked done or interim whose checks only count or fetch (dom-count, fetch-json,
 *                  no-page-errors) FAILS: nobody used it
 *   new-entry      { path*, index*, within?, rows?, set? }         the list updates itself: one made-up entry is added to what `index`
 *                  (an address on the origin or an API) answers, in the browser only, and the page must show it. The entry is a copy
 *                  of the newest one with another title and link; `set` overrides columns (a date, a category the page filters on),
 *                  `rows` is the path to the array when it is not `data`. Nothing is published. A typed list fails: it never
 *                  asks for the index. An index on another host is first read by the page itself: refused there = it fails, whatever a made-up answer shows. Also says how many entries the page has without JavaScript.
 *   by-date        { path*, watch*, at*, gone*, comes*, from? }     a list that moves on with the calendar and has no control, on the source neither: the
 *                  page is opened today (or with the clock at `from`) and with the clock at `at` ("2027-03-02T12:00:00Z"); the entry `gone` must be
 *                  shown first and not then, `comes` then and not first, as on the source at these dates. When the list has a control here, another check must use it too
 *   --require-operated   every feature marked done or interim also says what updates it, `updates: { source, here }`:
 *                  "nobody" (a menu, a player), "author", or the index, sheet or API address. A list that updates itself on the
 *                  source and is typed here is not done; one with an address here needs a `new-entry` or `search-query` check
 *   --require-operated   what our pages load from other hosts. Every page is looked at once. From the source's own address (site.originUrl in
 *                  stardust/state.json, or --source) nothing may come, pictures and fonts included: it is gone when the domain moves.
 *                  A script, data or a frame of any other host must be named by a feature: `outside: [{ host, kind: "embedded" (their code) |
 *                  "data", owner: "what the owner has to allow" }]`. Such a feature is used twice on --origin and twice on --live (default: the
 *                  .aem.live of an .aem.page origin), one after the other. A request that fails there FAILS: 404, a wrong address, our own
 *                  security rules, no answer. When the service itself refuses our address, and serves the source, the row says OWNER: not done,
 *                  first in the report with what to allow, and the exit code does not count it. The hole it leaves is ours: `service-link` FAILS when no
 *                  link stands in that place, at 360 and 1440 px, to the service's own page of this very content (service-link.mjs says what is enough).
 *                  An answer 200 of nothing but an error is a refusal too, when the source's page, loaded once for it, gets the content. An answer that a cache may keep, with a permission
 *                  that may not be the same for everyone (one address, Vary: Origin, a file store that gives it on request), passes and "depends on
 *                  the place". NOT SEEN: a service that gives `*` on request only, without any of these signs. An embedded widget is loaded once more
 *                  with its data refused in this browser: a page without a link to the service then is REPAIR, listed, no failure. Third-party pictures, fonts and style sheets
 *                  are not looked at
 *   --require-operated   numbers the live page changes by itself: the same text with other digits, or no number, in another frozen look (replica/gates). Each is
 *                  loaded here by a feature with a check on that page, or named in parity.json's own list `fixed: [{ value, on: "/path",
 *                  source }]`, which the report gives to the owner, or `{ value, on, why: "by width" }` when it is the page's own text and only the
 *                  width changes it ("Slide 1 of 5"), which the report lists as said by the run; else it FAILS. Not found: a number equal in all looks or of one digit, two small ones like "1 / 5", one
 *                  hidden at a width, a price or date that changes by the day
 *   search-query   { path*, param?, term*, resultSelector*, titleSelector?, expectIncludes?, expectCount?, expectTitles?[], countTolerance? }
 *                  the results are compared with what the SOURCE showed for the same term (read during detect,
 *                  recorded here — at least one expectation): a result includes expectIncludes; the result COUNT
 *                  equals expectCount (± countTolerance, default 0); the top titles (≤ 3) equal expectTitles as a
 *                  set; no two results share title + text. A count mismatch FAILS — a recorded hands-off run's
 *                  typeahead returned 10 entries (two home pages under one title) where the source returned 3.
 *                  Exported as `compareSearchResults(results, check)` for the unit test and the qa check.
 *   form-flow      { path*, form?, submit*, fill*, statusSelector?, endpointPattern?, successIncludes?, answer?, sends? } empty submit refused,
 *                  filled submit sent to the right address. NOTHING LEAVES THE ORIGIN: from the first press on, a send to any other address is
 *                  caught and gets a made-up answer (200 with `answer`, default {}), so the success text can be tested; it proves nothing about
 *                  that service. A form of several steps is filled and pressed until no new step comes, at most five times: `fill` names the fields
 *                  of all steps. sends: false = the form has no address yet: it must send nothing, and at the end a visitor must see an element
 *                  with the attribute data-not-sent that says so. What appears at the end may not be a sentence of the source's page
 *                  (stardust/current/pages): there it was sent. The sentence stands in the report, for the owner
 *                  `submit` and a field of `fill` may be written as they stand inside the form, or in full; a field by its name or by "#id"
 *   --require-operated   the customer's tags, for a site that keeps its design and its domain ("flow": "replica" in stardust/state.json, no martech contract): our page
 *                        is opened under the customer's address in a browser that reaches nobody, and has to start the same tags as the live page, tied to
 *                        consent as there (tags-check.mjs, live-tags.mjs; reference/martech.md). `leftOut` changes nothing in it.
 *   --require-operated   a form marked interim without a form-flow check FAILS
 *   Every press: the cookie question of our own page that lies over the control is answered first, and the result says so; no step for it in the
 *                  list. Not in a check that names it (cookie, consent). Whatever else lies there is named, and the check fails
 *   video-plays    { path*, trigger?, iframeSelector?, videoSelector?, playbackHost?, reducedMotionPauses?, sourceTrigger? }
 *                  PLAYBACK, not presence: a vendor iframe must issue a playback request to playbackHost with
 *                  status < 400; a native <video> (scrolled to ≥ ¼ visible) must be PLAYING — not paused,
 *                  currentTime advancing between two samples; with reducedMotionPauses the page is reloaded
 *                  under prefers-reduced-motion and the video must be paused. "Video elements present and
 *                  controllable" passed 26/26 on a recorded run while nothing played — the capture freeze
 *                  (video at t=0) had become the spec. Exported as `judgeVideoPlayback(sample, check)`.
 *                  When the player says that it takes this machine for a robot, the same player is started on the source's page at once
 *                  (sourceTrigger: what has to be pressed there first, a selector or a list). The same refusal there = LOOK ONCE: a person presses play once, no
 *                  further try is of use, and the exit code does not count it. It plays there = tried once more here, then FAIL. A film that played in an earlier
 *                  check of the same documents and code, or in this one, stays passed; also after changes elsewhere, while the film, its player, its block and the
 *                  scripts are the same (`filmCode`).
 *   consent-gate   { path*, forbiddenHosts*[] }                    no request to those hosts before consent
 *   martech        { path*, mode*: gate|accept, forbiddenHosts?[], expect?[{ id, hosts[] }], productionHosts?[] }
 *                  gate: no forbiddenHosts host is requested; accept: each expected id requests one of its hosts.
 *                  Cross-site requests are aborted once their host is recorded, so a replay never sends a hit to a
 *                  production account; skipped on a production host. Built by `martechChecks(contract)`.
 *   no-page-errors { paths*[] }                                    no uncaught exceptions
 * Every check also records the third-party request statuses it observed, so a
 * probe-induced failure is distinguishable from a vendor restriction.
 *
 * --contract (default: stardust/martech-contract.json when it exists, written only by `dynamics-plan --martech`)
 * appends the martech feature; with a contract and no parity file only the martech checks run.
 */
/* eslint-disable no-await-in-loop, no-restricted-syntax, max-len */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { onSource, playersOf, refusedPlayer } from './refusal.mjs';
import { byOwner, deliveredCode, errorsProved, formsOfOthers, judgeOutside, lookAtPages, measuringInCode, sourceUses, watchOutside, withoutData } from './outside.mjs';
import { oldCopies, sayOld } from './old-copy.mjs';
import { contentsOf, linkInstead } from './service-link.mjs';
import { byWidth, changing, judgeChanging, looksOf } from './changing.mjs';
import { clearWay, coverOf, fieldOf, inForm, wasAnswered, whenReady } from './press.mjs';
import { checkTags, ownerTags } from './tags-check.mjs';
import { USED, codeNow, featuresDue, noteUse } from './used.mjs';
import { arg, buildDigest, flag, readJSON, writeJSON, writeText, provenance, openBrowser, newContext, goto, openStill, resolveAuthHeader, attachOriginAuth, uncounted, measures, sameSite, stopOnSetupError, deliveredUrl, documentUrl } from './lib.mjs';
await import(new URL('../../stardust/scripts/printed.mjs', import.meta.url)).catch(() => import(new URL('../stardust/printed.mjs', import.meta.url))).then((m) => m.count(import.meta.url), () => {}); // how much this call prints

const settle = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** Runs IN THE PAGE: does this control send what a visitor typed? A search or filter does not: it asks for a list. */
export const sendsForm = (el) => {
  const b = el.closest('button, input'); const f = b && b.form; if (!f || !['submit', 'image'].includes(b.type) || f.closest('[role=search], search')) return false;
  return f.method === 'post' || [...f.elements].some((x) => x.localName === 'textarea' || (x.localName === 'input' && ['text', 'email', 'tel', 'url', 'number', 'password', 'date', 'file'].includes(x.type) && !/^(q|s|query|search.*|keywords?)$/i.test(x.name)));
};

/**
 * No form leaves our own origin: once `on`, a request of any page, frame or window of `ctx` to another origin is caught when it is not a GET, when it
 * opens a page, or when its address holds a filled value. It gets a made-up answer. sent = what was sent, [{ to, caught }]; caught and not in it:
 * a visit counter's beacon, a frame that only loads. What goes through a WebSocket is not caught.
 */
export async function lockSends(ctx, origin, { fill = {}, answer = {} } = {}) {
  let on = false; const sent = []; const own = new URL(origin).origin; const values = Object.values(fill).map((v) => String(v).toLowerCase()).filter((v) => v.length > 3);
  const holds = (t) => { let s = String(t || '').replace(/\+/g, ' '); try { s = decodeURIComponent(s); } catch { /* as it is */ } return values.some((v) => s.toLowerCase().includes(v)); };
  await ctx.route('**/*', async (route) => {
    const q = route.request(); const u = new URL(q.url()); const data = !['GET', 'HEAD', 'OPTIONS'].includes(q.method()); const typed = holds(u.search) || holds(q.postData());
    if (!on || !/^http/.test(u.protocol)) return route.fallback();
    if (u.origin === own) { if (data && ['xhr', 'fetch', 'document'].includes(q.resourceType())) sent.push({ to: u.href, caught: false }); return route.fallback(); }
    if (!data && q.method() !== 'OPTIONS' && !q.isNavigationRequest() && !typed) return route.fallback();
    let inFrame = false; try { inFrame = q.isNavigationRequest() && !!q.frame().parentFrame(); } catch { /* a new window */ }
    if (q.method() !== 'OPTIONS' && (typed || ((data || !inFrame) && ['xhr', 'fetch', 'document'].includes(q.resourceType())))) sent.push({ to: u.href, caught: true });
    if (q.isNavigationRequest()) return route.fulfill({ status: 204 }); // the page stays
    const h = q.headers(); const cors = { 'access-control-allow-origin': h.origin || '*', 'access-control-allow-credentials': 'true', 'access-control-allow-methods': h['access-control-request-method'] || q.method(), 'access-control-allow-headers': h['access-control-request-headers'] || '*' };
    return q.method() === 'OPTIONS' ? route.fulfill({ status: 204, headers: cors }) : route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: typeof answer === 'string' ? answer : JSON.stringify(answer) });
  });
  return { sent, on: () => { on = true; } };
}

/** The words of one text as sentences, spelled alike: small letters, one space, no mark at the end. Fewer than three words are no sentence, unless the language sets no spaces. Pure. */
export const sentencesOf = (text) => String(text).split(/(?<=[.!?…])\s+|(?<=[。！？])|\n+/).map((t) => t.replace(/\s+/g, ' ').trim().toLowerCase().replace(/[.!?…。！？\s]+$/, '')).filter((t) => t.split(' ').length > 2 || (/[\u0e00-\u0eff\u3040-\u30ff\u3400-\u9fff]/.test(t) && t.length > 7));
/** What the source's captured pages say, hidden texts too: a function that tells whether a sentence is theirs, or null when no page was captured. They are read when the first is asked for. */
export function saidBySource(dir) {
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.html')) : []; if (!files.length) return null;
  const chars = { amp: '&', nbsp: ' ', quot: '"', apos: "'", lt: '<', gt: '>', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', ndash: '–', mdash: '—' }; const texts = new Map();
  const textOf = (f) => { if (!texts.has(f)) texts.set(f, readFileSync(join(dir, f), 'utf8').replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/&#(x?)([\da-f]+);/gi, (_, x, n) => String.fromCodePoint(parseInt(n, x ? 16 : 10) || 32)).replace(/&(\w+);/g, (m, n) => chars[n] || m).replace(/\s+/g, ' ').toLowerCase()); return texts.get(f); };
  return (sentence) => files.some((f) => textOf(f).includes(sentence));
}
/**
 * The verdict of a form-flow check. sent = every send, the first emptyPosted of them by the empty press; says = the success text is there. For a form
 * without an address: told = what the element with data-not-sent says at the end, '' when a visitor sees none; copied = sentences of the source's page
 * that came with the last press. Pure.
 */
export function judgeForm({ emptyRefused, emptyStatus = '', sent, emptyPosted, says, steps = 1, told = '', copied = [], unfilled = [] }, c = {}) {
  const filled = sent.slice(emptyPosted); const caught = sent.find((x) => x.caught); const none = c.sends === false; const q = (t) => `"${t.slice(0, 160)}"`;
  const arrived = c.endpointPattern ? filled.some((x) => new RegExp(c.endpointPattern).test(x.to)) : filled.length > 0; const right = none ? sent.length === 0 && !!told && !copied.length : arrived;
  const honest = told ? `says at the end: ${q(told)}` : 'NOBODY IS TOLD that nothing was sent: no element with data-not-sent is seen at the end, with a sentence that says so';
  return {
    pass: emptyRefused && right && says, ...(none && { told }),
    detail: `empty refused: ${emptyRefused}${emptyStatus ? ` ("${emptyStatus}")` : ''} · ${none ? `nothing sent: ${sent.length === 0}` : `filled sent: ${arrived}`}${sent.length ? ` (${sent.at(-1).to.slice(0, 80)})` : ''}${steps > 1 ? ` · ${steps} steps` : ''} · ${none ? honest : `success copy: ${says}`}${none && !says ? ` · successIncludes is not there: ${q(c.successIncludes)}` : ''}${copied.length ? ` · shows the source's own words, and there it was sent: ${q(copied[0])}` : ''}${unfilled.length ? ` · left empty, \`fill\` does not name: ${unfilled.join(', ')}` : ''}${caught ? ` · CAUGHT, NOT SENT: ${caught.to.slice(0, 80)}. Its answer was made up by this check, the service was not tried` : ''}`,
  };
}
/** In the page: the texts a visitor sees or can scroll to, each { t, label: on a button or link, mark: on or in data-not-sent }. */
function seenTexts() {
  const up = (e) => e.parentElement || e.getRootNode().host || null; const own = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim());
  const seen = (e) => {
    if (!e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || /^rgba\(.*, 0\)$|^transparent$/.test(getComputedStyle(e).color)) return false;
    const b = e.getBoundingClientRect(); let [l, t, r, d] = [b.left, b.top, b.right, b.bottom]; let clear = 1; let fixed = false;
    for (let p = e; p; p = up(p)) {
      const s = getComputedStyle(p); clear *= Number(s.opacity); fixed ||= s.position === 'fixed'; if (/inset\((50|100)%/.test(s.clipPath) || /^rect\((0|1)px, (0|1)px, (0|1)px, (0|1)px\)$/.test(s.clip)) return false;
      if (p !== e && p !== document.body && p !== document.documentElement && s.overflow !== 'visible') { const o = p.getBoundingClientRect(); const x = /auto|scroll/.test(s.overflowX); const y = /auto|scroll/.test(s.overflowY); if (!x) { l = Math.max(l, o.left); r = Math.min(r, o.right); } if (!y) { t = Math.max(t, o.top); d = Math.min(d, o.bottom); } }
    }
    if (clear < 0.2 || r - l < 3 || d - t < 3 || r <= 0 || l >= window.innerWidth) return false; return fixed ? d > 0 && t < window.innerHeight : d + window.scrollY > 0;
  };
  return window.stardustRead.els(document.body).filter((e) => !/^(script|style|template|noscript|option)$/.test(e.localName) && own(e) && !(e.parentElement && own(e.parentElement)) && seen(e))
    .map((e) => { let mark = false; for (let p = e; p; p = up(p)) mark ||= p.hasAttribute('data-not-sent'); return { t: (e.innerText || '').replace(/\s+/g, ' ').trim(), label: !!e.closest('a[href],button,[role=button]'), mark }; }).filter((x) => x.t);
}

const services = new WeakMap(); // context → { hosts }: what the feature in use names, set by replay()
/** Loads a page and waits for its own requests and those of the feature's services, not for frames of others (lib.mjs openStill). */
const openFor = (ctx, page, url) => openStill(page, url, { named: services.get(ctx)?.hosts });
/** The hosts a feature and its check name: they are waited for. Pure. */
export const hostsNamed = (f, c) => [...(f.outside || []).map((o) => o.host), c.playbackHost, ...(c.forbiddenHosts || [])].filter((h) => typeof h === 'string' && h);
async function openPage(ctx, origin, path) {
  const page = await ctx.newPage();
  const errors = []; const thirdParty = [];
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 160)));
  page.on('response', (r) => { try { const u = new URL(r.url()); if (!sameSite(u.host, new URL(origin).host) && thirdParty.length < 60) thirdParty.push({ host: u.host, status: r.status(), type: r.request().resourceType() }); } catch { /* ignore */ } });
  await openFor(ctx, page, origin + path);
  await settle(1200);
  return { page, errors, thirdParty };
}
const summarize = (tp) => { const m = {}; for (const t of tp) { const k = `${t.host}:${t.status}`; m[k] = (m[k] || 0) + 1; } return Object.entries(m).slice(0, 12).map(([k, n]) => `${k}×${n}`).join(' '); };
const DIALOG = 'dialog[open], [role=dialog]:not([hidden]), [aria-modal=true]';

/**
 * Compare a results list `[{ title, text, href }]` with the expectations recorded from the SOURCE
 * for the same term: `expectIncludes` (a result carries this text/href), `expectCount` (the
 * source's result count, ± `countTolerance`, default 0), `expectTitles` (the source's top titles;
 * the first ≤ 3 are compared as a set with the top results here). Two results sharing title + text
 * are duplicates and fail. Pure — no browser, no network — so the unit test drives it directly.
 * Returns { pass, detail, reasons[] }.
 */
/**
 * Put into every page before its own scripts: reading THROUGH open shadow roots, where innerText, textContent and querySelectorAll stop. The checks' own
 * selectors need no help: Playwright's locators go through.
 */
export function readDeep() {
  const kids = (e) => [...(e.shadowRoot ? e.shadowRoot.children : []), ...e.children]; const drawn = (e) => !/^(style|script|template)$/.test(e.localName);
  const els = (e) => [e, ...kids(e).flatMap(els)];
  const inner = (e, read) => els(e).flatMap((x) => (x.shadowRoot ? [...x.shadowRoot.children].filter(drawn) : [])).map(read);
  window.stardustRead = {
    els,
    /** what a visitor reads, shadow roots included */
    text: (e) => [e.innerText || '', ...inner(e, (x) => (x.checkVisibility() ? x.innerText || '' : ''))].join('\n'),
    /** textContent, shadow roots included */
    content: (e) => [e.textContent || '', ...inner(e, (x) => x.textContent || '')].join(' '),
  };
}
/** In the page: what the watched region shows now. */
function readWatched(el) {
  const kids = (e) => [...(e.shadowRoot ? e.shadowRoot.children : []), ...e.children];
  const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const all = window.stardustRead.els(el).slice(0, 4000); const origin = el.getBoundingClientRect();
  return {
    text: window.stardustRead.text(el).replace(/\s+/g, ' ').trim(),
    children: Math.max(...all.map((e) => kids(e).filter(seen).length)),
    places: all.filter((e) => kids(e).length === 0 || e.parentElement === el).slice(0, 200).map((e) => { const r = e.getBoundingClientRect(); return `${Math.round(r.left - origin.left)},${Math.round(r.top - origin.top)},${Math.round(r.width)},${Math.round(r.height)}`; }).join(' '),
    state: all.map((e) => ['aria-expanded', 'aria-selected', 'aria-hidden', 'aria-current', 'open', 'hidden'].map((a) => (e.hasAttribute(a) ? `${a}=${e.getAttribute(a)}` : '')).join('')).join('|'),
  };
}

/** Pure verdict of click-changes: which parts differ after the click, leaving out those that change by themselves. */
export function judgeChange(before, idle, after, { expectIncludes, minAdded } = {}) {
  if (!before || !after) return { pass: false, detail: 'the watched region is gone' };
  const changed = ['text', 'children', 'places'].filter((k) => before[k] !== after[k] && (!idle || idle[k] === before[k]));
  const state = before.state !== after.state;
  const added = after.children - before.children;
  const reasons = [];
  if (!changed.length) reasons.push(state ? 'only an attribute changed, nothing visible did' : 'nothing changed');
  if (expectIncludes && !after.text.toLowerCase().includes(String(expectIncludes).toLowerCase())) reasons.push(`"${expectIncludes}" not shown`);
  if (minAdded && added < minAdded) reasons.push(`${added} added (min ${minAdded})`);
  return { pass: reasons.length === 0, detail: reasons.length ? reasons.join('; ') : `changed: ${changed.join(', ')}${added ? ` (${added > 0 ? '+' : ''}${added} children)` : ''}` };
}

/** The verdict of by-date. now, then: what the list shows today (or on the date `from`) and on the date `at`; used: another check of the feature uses it. Pure. */
export function judgeByDate(now, then, { at: day, from = 'today', gone, comes } = {}, used = false) {
  if (!now || !then) return { pass: false, detail: 'nothing matches watch' };
  const has = (x, t) => x.text.replace(/\s+/g, ' ').toLowerCase().includes(String(t).replace(/\s+/g, ' ').toLowerCase()); const reasons = [];
  if (!gone || !comes) reasons.push('gone and comes are missing: an entry of now that is over by then, and one that is shown only then');
  if (gone && !has(now, gone)) reasons.push(`"${gone}" is not shown on ${from}`); if (gone && has(then, gone)) reasons.push(`"${gone}" is still shown on ${day}`);
  if (comes && has(now, comes)) reasons.push(`"${comes}" is shown on ${from} already`); if (comes && !has(then, comes)) reasons.push(`"${comes}" is not shown on ${day}`);
  if (now.controls && !used) reasons.push(`the list has ${now.controls} control(s): a check has to use them too`);
  return { pass: reasons.length === 0, detail: reasons.length ? reasons.join('; ') : `on ${day} "${gone}" is gone and "${comes}" is there` };
}

/** Checks that look at a feature without using it. */
export const PASSIVE = ['dom-count', 'fetch-json', 'no-page-errors', 'load'];
/** Features reported as working whose checks never use them. */
export function notOperated(features = []) {
  return features.filter((f) => /^(done|interim)/.test(f.status || '') && !(f.checks || []).some((c) => !PASSIVE.includes(c.type)));
}

/** A form another company shows in its frame, by what the list says: the full run looks into the frame (outside.mjs formsOfOthers). Pure. */
export const framedForm = (f) => /^(f|forms?)$/i.test(f.class || '') && (f.outside || []).some((o) => o.kind === 'embedded');
/** Forms that send nothing yet and that no form-flow check goes through: nobody knows what they tell the visitor. Pure. */
export const notGoneThrough = (features = []) => features.filter((f) => /^interim/.test(f.status || '') && /^(f|forms?)$/i.test(f.class || '') && !(f.checks || []).some((c) => c.type === 'form-flow'));

/**
 * Features whose answer to "what updates this?" does not hold: [{ f, why }]. Pure.
 * updates.source = on the source site, updates.here = on the new one: 'nobody', 'author' or an address.
 */
export function notUpdated(features = []) {
  const self = (v) => !!v && !/^(nobody|author)$/i.test(v); const out = [];
  for (const f of features) {
    if (!/^(done|interim)/.test(f.status || '')) continue;
    const u = f.updates || {}; const types = (f.checks || []).map((c) => c.type);
    if (!u.source || !u.here) out.push({ f, why: 'updates.source and updates.here are missing: nobody, author, or the address that feeds it' });
    else if (self(u.source) && !self(u.here) && f.status.startsWith('done')) out.push({ f, why: `updated by ${u.source} on the source, by ${u.here} here: feed it, or mark it interim and list it for the owner` });
    else if (self(u.here) && !types.some((t) => ['new-entry', 'search-query'].includes(t))) out.push({ f, why: `fed by ${u.here}, but no new-entry check proves it` });
  }
  return out;
}

export const TEST_ENTRY = { title: 'Stardust test entry', slug: 'stardust-test-entry' };
const at = (o, path) => (path ? path.split('.').reduce((x, k) => (x == null ? x : x[k]), o) : Array.isArray(o) ? o : o && (o.data || o.results || o.items));
/** The index's answer with one more entry, first: a copy of the newest row under another title and link. Null when there is no row to copy. Pure. */
export function withTestEntry(json, { rows, set = {} } = {}) {
  const copy = JSON.parse(JSON.stringify(json)); const list = at(copy, rows);
  if (!Array.isArray(list) || !list.length || typeof list[0] !== 'object') return null;
  const time = (r) => Math.max(0, ...Object.entries(r).filter(([k, v]) => /date|publish|start/i.test(k) && v).map(([, v]) => (Number(v) || Date.parse(v) || 0)));
  const e = JSON.parse(JSON.stringify(list.reduce((m, r) => (time(r) > time(m) ? r : m), list[0])));
  for (const [k, v] of Object.entries(e)) if (typeof v === 'string') {
    if (/title|heading|headline|^name$/i.test(k)) e[k] = TEST_ENTRY.title;
    else if (/^(path|url|link|href|permalink|slug)$/i.test(k)) e[k] = `${v.replace(/\/$/, '')}-${TEST_ENTRY.slug}`;
  }
  list.unshift({ ...e, ...set });
  for (const k of ['total', 'limit']) if (typeof copy[k] === 'number') copy[k] += 1;
  return copy;
}

// Two reads of the first matching <video>, 800 ms apart, after scrolling it to the viewport centre.
// Null when the page has no such element.
async function sampleVideo(page, selector) {
  const film = page.locator(selector).first();
  const read = () => film.evaluate((v) => {
    const r = v.getBoundingClientRect();
    const visible = Math.max(0, Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0)) / (r.height || 1);
    return { autoplay: v.hasAttribute('autoplay'), paused: v.paused, t: v.currentTime, readyState: v.readyState, visible: Math.round(visible * 100) / 100, src: (v.currentSrc || v.src || '').slice(0, 160) };
  });
  if (!await film.count()) return null;
  await film.evaluate((v) => v.scrollIntoView({ block: 'center' }));
  await settle(1500);
  const a = await read();
  await settle(800);
  const b = await read();
  return { found: true, autoplay: a.autoplay, src: a.src, visible: b.visible, readyState: b.readyState, paused: b.paused, t0: a.t, t1: b.t };
}

// Pure verdict for `video-plays`: sample = { iframe, video, reduced, vendorOk, vendorRequests } where
// video/reduced are sampleVideo() results (null = no <video>). Presence alone never passes.
export function judgeVideoPlayback({ iframe = false, video = null, reduced = null, vendorOk = false, vendorRequests = 0 } = {}, check = {}) {
  const reasons = [];
  const playing = !!video && !video.paused && video.t1 > video.t0;
  if (video && !playing) reasons.push(`video not playing (paused ${video.paused}, Δt ${(video.t1 - video.t0).toFixed(2)}s, readyState ${video.readyState}, ${Math.round((video.visible || 0) * 100)}% visible)`);
  if (video && reduced && (!reduced.paused || reduced.t1 > reduced.t0)) reasons.push('video plays under prefers-reduced-motion');
  if (check.playbackHost && !vendorOk) reasons.push(`no playback request to ${check.playbackHost} with status < 400 (${vendorRequests} seen)`);
  if (!video && !iframe) reasons.push('no player: neither a vendor iframe nor a <video> found');
  const detail = [`iframe/video: ${iframe}`, video ? `video ${playing ? 'playing' : 'NOT playing'} (Δt ${(video.t1 - video.t0).toFixed(2)}s)` : 'no <video>',
    check.playbackHost ? `playback requests ${vendorRequests} (${vendorOk ? 'ok' : 'none ok'})` : null, reduced ? `reduced-motion: ${reduced.paused ? 'paused' : 'PLAYING'}` : null]
    .filter(Boolean).join(' · ');
  return { pass: reasons.length === 0, playing, reasons, detail: reasons.length ? `${detail} · ${reasons.join('; ')}` : detail };
}

export function compareSearchResults(results, { expectIncludes, expectCount, expectTitles, countTolerance = 0 } = {}) {
  const norm = (x) => String(x ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
  const rows = (Array.isArray(results) ? results : []).map((r) => (typeof r === 'string' ? { title: norm(r), text: norm(r), href: '' } : { title: norm(r.title), text: norm(r.text), href: norm(r.href) }));
  const hasCount = expectCount !== undefined && expectCount !== null && expectCount !== '' && Number.isFinite(Number(expectCount));
  const wantCount = hasCount ? Number(expectCount) : null;
  const titles = Array.isArray(expectTitles) ? expectTitles.map(norm).filter(Boolean) : [];
  const reasons = [];
  if (!expectIncludes && !hasCount && !titles.length) reasons.push('no expectation recorded (expectIncludes | expectCount | expectTitles)');
  if (!rows.length && !(hasCount && wantCount === 0)) reasons.push('no results');
  if (expectIncludes) {
    const needle = norm(expectIncludes);
    if (!rows.some((r) => `${r.title} ${r.text} ${r.href}`.includes(needle))) reasons.push(`expected "${expectIncludes}" MISSING`);
  }
  if (hasCount) {
    const tol = Math.max(0, Number(countTolerance) || 0);
    if (Math.abs(rows.length - wantCount) > tol) reasons.push(`count ${rows.length} vs source ${wantCount}${tol ? ` (±${tol})` : ''}`);
  }
  if (titles.length) {
    const n = Math.min(3, titles.length);
    const want = titles.slice(0, n); const got = rows.slice(0, n).map((r) => r.title);
    const missing = want.filter((t) => !got.includes(t)); const unexpected = got.filter((t) => !want.includes(t));
    if (missing.length || unexpected.length) reasons.push(`top-${n} titles differ — source: ${want.join(' | ')} · here: ${got.join(' | ') || '(none)'}`);
  }
  const seen = new Set(); const dupes = [];
  for (const r of rows) { const k = `${r.title}|${r.text}`; if (seen.has(k)) { if (!dupes.includes(r.title)) dupes.push(r.title); } else seen.add(k); }
  if (dupes.length) reasons.push(`duplicates (title + text): ${dupes.slice(0, 3).map((d) => `"${d.slice(0, 40)}"`).join(', ')}`);
  const summary = `${rows.length} results${hasCount ? ` (source ${wantCount})` : ''}${rows[0] ? ` · first: ${rows[0].title.slice(0, 60)}` : ''}`;
  return { pass: reasons.length === 0, detail: reasons.length ? `${summary} · ${reasons.join(' · ')}` : `${summary} · matches the source`, reasons };
}

const DEFAULT_CONTRACT = 'stardust/martech-contract.json';
const hostOf = (u) => { try { return new URL(u).host; } catch { return ''; } };

/** off by default: nothing on `/`; with `?martech=on` a category-gated route waits for consent; enabled ones load on accept.
 * The Web SDK (`aemMartech`) counts as one more route whose host is its edge domain. */
export function martechChecks(contract) {
  const { cmp } = contract.consent || {};
  const am = contract.aemMartech;
  const routes = [...(contract.routes || []), ...(am ? [{ id: 'aem-martech', edge: am.config?.edgeDomain || am.plugin?.edge || 'edge.adobedc.net', category: am.category, enabled: am.enabled }] : [])];
  const enabled = routes.filter((r) => r.enabled);
  const base = { type: 'martech', productionHosts: contract.productionHosts || [] };
  const host = (r) => r.edge || hostOf(r.src);
  const checks = [{ ...base, path: '/', mode: 'gate', forbiddenHosts: [...new Set([...routes.map(host), hostOf(cmp?.src)])].filter(Boolean).sort() }];
  const gated = enabled.filter((r) => r.category).map(host);
  if (gated.length) checks.push({ ...base, path: '/?martech=on', mode: 'gate', forbiddenHosts: [...new Set(gated)].sort() });
  const expect = [...(cmp?.enabled ? [{ id: 'cmp', hosts: [hostOf(cmp.src)] }] : []), ...enabled.map((r) => ({ id: r.id, hosts: [host(r)] }))];
  if (expect.length) checks.push({ ...base, path: '/?martech=on&consent=accept', mode: 'accept', expect });
  return { id: 'martech', feature: 'martech: consent + tag routing', class: 'T', status: enabled.length || cmp?.enabled ? 'owner-enabled' : 'scaffolded-off', checks };
}

export function judgeMartechRequests(hosts, c) {
  const hits = (p) => hosts.filter((h) => h === p || h.endsWith(`.${p}`));
  if (c.mode === 'gate') {
    const leaked = [...new Set((c.forbiddenHosts || []).flatMap(hits))];
    return { pass: leaked.length === 0, detail: leaked.length ? `tags fired without consent: ${leaked.join(', ')}` : `no tag host requested (${(c.forbiddenHosts || []).length} gated · ${hosts.length} cross-site host(s) blocked)` };
  }
  const expect = c.expect || [];
  const missing = expect.filter((g) => !g.hosts.some((p) => hits(p).length));
  return { pass: expect.length > 0 && missing.length === 0, detail: missing.length ? `not requested after consent: ${missing.map((g) => `${g.id} (${g.hosts.join(' | ')})`).join(', ')}` : `${expect.length} route(s) requested after consent` };
}

/** Starts the film of a video-plays check on our page once. refused = the player takes this machine for a robot. */
async function filmLook(c, ctx, origin, f) {
  const { page, thirdParty } = await openPage(ctx, origin, c.path);
  if (c.trigger) { const target = page.locator(c.trigger).first(); await clearWay(target, c, f); await whenReady(target); await page.click(c.trigger, { timeout: 8000 }); await settle(4000); } else await settle(3000);
  const frames = c.iframeSelector || 'iframe[src*="player" i], dialog iframe, [role=dialog] iframe'; const iframe = await page.locator(frames).count() > 0;
  const videoSel = c.videoSelector || 'video';
  const video = await sampleVideo(page, videoSel);
  let reduced = null;
  if (video && c.reducedMotionPauses) {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    if (c.trigger) { await whenReady(page.locator(c.trigger).first()); await page.click(c.trigger, { timeout: 8000 }); }
    await settle(2000);
    reduced = await sampleVideo(page, videoSel);
  }
  const refused = iframe ? await refusedPlayer(page, frames) : null; const at = iframe ? await playersOf(page, frames, c.trigger) : null; await page.close();
  const playback = c.playbackHost ? thirdParty.filter((t) => new RegExp(c.playbackHost, 'i').test(t.host)) : [];
  const ok = playback.some((t) => t.status < 400); const failed = playback.filter((t) => t.status >= 400);
  const v = judgeVideoPlayback({ iframe, video, reduced, vendorOk: ok, vendorRequests: playback.length }, c);
  return { pass: v.pass && !refused, refused, at, detail: `${v.detail}${!v.pass && iframe && !c.trigger && !playback.length ? ' · nothing was pressed: does the film wait for a press on the source? Then the entry lacks "trigger", what a visitor presses (the frame itself, or the button on it)' : ''}${failed.length ? ` · ${failed.length} ≥400 — check whether the probe leaked auth to the vendor` : ''}`, thirdParty };
}

const RUNNERS = {
  /** made by this script for a round that only has to load the page; not a check type */
  async load(c, { ctx, origin }) { const { page, thirdParty } = await openPage(ctx, origin, c.path); await page.close(); return { pass: true, detail: 'loaded', thirdParty }; },
  async 'fetch-json'(c, { ctx, origin }) {
    const { page } = await openPage(ctx, origin, '/');
    const r = await page.evaluate(async (u) => { const res = await fetch(u); const t = await res.text(); let j = null; try { j = JSON.parse(t); } catch { /* not json */ } const rows = j ? (Array.isArray(j) ? j.length : Array.isArray(j.data) ? j.data.length : (j.total ?? Object.keys(j).length)) : -1; return { status: res.status, rows, keys: j && !Array.isArray(j) ? Object.keys(j).slice(0, 10) : [] }; }, c.url.startsWith('http') ? c.url : origin + c.url);
    await page.close();
    const okRows = c.minRows === undefined || r.rows >= c.minRows; const okKeys = !c.expectKeys || c.expectKeys.every((k) => r.keys.includes(k));
    return { pass: r.status < 400 && r.rows >= 0 && okRows && okKeys, detail: `${r.status} · ${r.rows} rows${r.keys.length ? ` · keys ${r.keys.join(',')}` : ''}` };
  },
  async 'dom-count'(c, { ctx, origin }) {
    const { page, thirdParty } = await openPage(ctx, origin, c.path);
    const n = await page.locator(c.selector).count();
    await page.close();
    return { pass: n >= c.min, detail: `${n} × ${c.selector} (min ${c.min})`, thirdParty };
  },
  async 'new-entry'(c, { ctx, origin, real = () => {} }) {
    const target = new URL(c.index, origin); let asked = 0; let added = 0; let links = []; const isIndex = (u) => u.origin === target.origin && u.pathname === target.pathname;
    const down = async (page, until) => { for (let i = 0; i < 12 && !(await until()); i += 1) { await page.evaluate((y) => window.scrollTo(0, y), i * 800); await settle(400); } };
    // Another host first gives its own answer, to the page itself: an answer made here reaches the page whatever the service allows, and a request beside the page can get another one than the browser.
    let refused = '';
    if (target.origin !== new URL(origin).origin) {
      const page = await ctx.newPage(); let answered = false; const mine = (q) => isIndex(new URL(q.url()));
      page.on('requestfinished', (q) => { if (mine(q)) answered = true; });
      page.on('requestfailed', (q) => { const why = q.failure()?.errorText || 'no answer'; if (mine(q) && why !== 'net::ERR_ABORTED') refused = why; }); page.on('response', (r) => { if (mine(r) && r.status() >= 400) refused = `it answers ${r.status()}`; });
      try { await openFor(ctx, page, origin + c.path).catch(() => {}); await down(page, () => answered || !!refused); } finally { await page.close(); } real();
    }
    const page = await ctx.newPage();
    try {
      await page.route(isIndex, async (route) => {
        asked += 1;
        const res = await route.fetch(); const json = await res.json().catch(() => null);
        const more = json && !(Number(new URL(route.request().url()).searchParams.get('offset')) > 0) ? withTestEntry(json, c) : null;
        if (!more) { await route.fulfill({ response: res }); return; }
        links = at(json, c.rows).map((r) => r.path || r.url || r.link || r.href).filter((x) => typeof x === 'string' && x.length > 1); added += 1;
        const from = await route.request().headerValue('origin'); await route.fulfill({ response: res, json: more, ...(from && { headers: { ...res.headers(), 'access-control-allow-origin': from, 'access-control-allow-credentials': 'true' } }) });
      });
      await openFor(ctx, page, origin + c.path).catch(() => {});
      let seen = false; const look = async () => {
        seen = await page.locator(c.within || 'body').evaluateAll((l, { title, slug }) => l.some((e) => window.stardustRead.text(e).toLowerCase().includes(title.toLowerCase()) || window.stardustRead.els(e).some((x) => x.matches(`a[href*="${slug}"]`) && x.checkVisibility())), TEST_ENTRY); return seen;
      }; await down(page, look); if (!seen) await look();
      const html = await (await ctx.request.get(origin + c.path)).text(); const served = new Set(links.filter((l) => html.includes(`"${l}"`))).size;
      const plain = links.length ? ` · ${served} entr${served === 1 ? 'y' : 'ies'} without JavaScript` : '';
      if (seen && refused) return { pass: false, detail: `${target.host} does not give our page ${target.pathname} (${refused}): a new entry shows up only when this check answers itself` };
      if (seen) return { pass: true, detail: `a new entry in ${target.pathname} shows up${plain}` };
      return { pass: false, mine: true, detail: !asked ? `the page never asks for ${target.pathname}: the list is typed, or fed by something else` : !added ? `${target.pathname} has no entries to copy (rows: ${c.rows || 'data'})` : `a new entry in ${target.pathname} does not show up${plain}` };
    } finally { await page.close(); }
  },
  async 'click-dialog'(c, { ctx, origin, feature }) {
    const { page, thirdParty } = await openPage(ctx, origin, c.path); await clearWay(page.locator(c.trigger).first(), c, feature);
    await page.click(c.trigger, { timeout: 8000 });
    await settle(1500);
    const dialog = page.locator(DIALOG); const d = await dialog.count() ? await dialog.first().evaluate((el) => { const r = el.getBoundingClientRect(); const { els, content } = window.stardustRead; const all = els(el).slice(1); const head = all.find((x) => x.matches('h1,h2,h3,[class*="heading" i],[class*="title" i]')); return { width: Math.round(r.width), heading: (head ? content(head) : '').replace(/\s+/g, ' ').trim().slice(0, 80), fields: all.filter((x) => x.matches('input,select,textarea')).length, iframe: all.some((x) => x.matches('iframe')) }; }) : null;
    let closed = null;
    if (d) { await page.keyboard.press('Escape'); await settle(500); closed = await dialog.count() === 0; }
    await page.close();
    const okH = !c.headingIncludes || (d && d.heading.toLowerCase().includes(c.headingIncludes.toLowerCase())); const okW = !c.minWidth || (d && d.width >= c.minWidth);
    return { pass: !!d && okH && okW && closed !== false, detail: d ? `dialog ${d.width}px · heading "${d.heading}" · ${d.fields} fields${d.iframe ? ' · iframe' : ''} · Escape closes: ${closed}` : 'no dialog opened', thirdParty };
  },
  async 'click-changes'(c, { ctx, origin, feature }) {
    const { page, thirdParty } = await openPage(ctx, origin, c.path);
    try {
      if (c.width) { await page.setViewportSize({ width: c.width, height: 900 }); await settle(600); }
      const trigger = page.locator(c.trigger).locator('visible=true').first(); await clearWay(trigger, c, feature); // before the first look: that the question goes is no change by the trigger
      const watch = page.locator(c.watch); const read = async () => (await watch.count() ? watch.first().evaluate(readWatched) : null);
      if (!await watch.count()) return { pass: false, detail: `nothing matches watch ${c.watch}`, thirdParty };
      await watch.first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await settle(600);
      const before = await read();
      await settle(600);
      const idle = await read(); // what moves without a click proves nothing
      if (await trigger.evaluate(sendsForm, null, { timeout: 8000 })) return { pass: false, detail: `${c.trigger} sends a form: only form-flow presses it, it lets nothing out`, thirdParty };
      await trigger.click({ timeout: 8000 });
      await settle(1500);
      const v = judgeChange(before, idle, await read(), c);
      return { ...v, thirdParty };
    } finally { await page.close(); }
  },
  async 'by-date'(c, { ctx, origin, feature }) {
    const [day, from] = [c.at, c.from].map((d) => (d ? new Date(d) : null)); if (!(day > 0) || (from && !(from > 0))) return { pass: false, detail: `at: "${c.at}"${c.from ? ` or from: "${c.from}"` : ''} is no date` };
    const load = async (clock) => {
      const page = await ctx.newPage(); if (clock) await page.clock.setFixedTime(clock);
      try {
        await openFor(ctx, page, origin + c.path).catch(() => {}); await settle(1200); const watch = page.locator(c.watch); if (!await watch.count()) return null;
        return await watch.first().evaluate((el) => ({ text: window.stardustRead.text(el), controls: window.stardustRead.els(el).filter((x) => x.matches('button, select, input, summary, [role=button], [role=tab]') && x.checkVisibility()).length }));
      } finally { await page.close(); }
    };
    return judgeByDate(await load(from), await load(day), c, (feature?.checks || []).some((x) => ![...PASSIVE, 'by-date'].includes(x.type)));
  },
  async 'search-query'(c, { ctx, origin }) {
    const sep = c.path.includes('?') ? '&' : '?';
    const { page, thirdParty } = await openPage(ctx, origin, `${c.path}${sep}${c.param || 'q'}=${encodeURIComponent(c.term)}`);
    await page.waitForSelector(c.resultSelector, { timeout: 15000 }).catch(() => {});
    const results = await page.locator(c.resultSelector).evaluateAll((l, ts) => l.map((el) => {
      const { els, content } = window.stardustRead; const inside = (q) => els(el).slice(1).find((x) => x.matches(q));
      const squash = (x) => String(x || '').replace(/\s+/g, ' ').trim();
      const t = ts ? inside(ts) : (el.matches('a, h1, h2, h3, h4') ? el : inside('h1, h2, h3, h4, [class*="title" i], a'));
      return { title: squash(content(t || el)), text: squash(content(el)), href: el.getAttribute('href') || inside('a')?.getAttribute('href') || '' };
    }), c.titleSelector || null);
    await page.close();
    const { pass, detail } = compareSearchResults(results, c);
    return { pass, detail, thirdParty };
  },
  async 'form-flow'(c, { origin, fresh, said, feature }) {
    const ctx = await fresh(); const lock = await lockSends(ctx, origin, c); const sent = lock.sent;
    try {
      const { page, thirdParty } = await openPage(ctx, origin, c.path);
      const scope = c.form || 'form'; const send = () => inForm(page, scope, c.submit); const press = async () => (await send()).first().click({ timeout: 8000 }); const missing = new Set(Object.keys(c.fill || {}));
      await clearWay((await send()).first(), c, feature); lock.on(); await press();
      await settle(600);
      const status = page.locator(c.statusSelector || `${scope} [class*="status" i], ${scope} [class*="error" i], ${scope} [aria-live]`); const emptyStatus = await status.count() ? await status.first().evaluate((e) => window.stardustRead.content(e).trim().slice(0, 80)) : '';
      const emptyPosted = sent.length;
      const invalid = await page.locator(`${scope} :invalid`).count() > 0;
      const emptyRefused = emptyPosted === 0 && (invalid || emptyStatus.length > 0);
      const look = () => page.evaluate(seenTexts).catch((e) => { if (c.sends === false && !sent.length) throw e; return []; }); // a form that is sent may leave the page
      const buttons = page.locator(`${scope} button, ${scope} input[type=submit]`).locator('visible=true');
      const stands = (l) => l.evaluateAll((els) => els.map((e, i) => [i, !e.disabled && !e.closest('[inert],[aria-disabled=true]') && e.checkVisibility({ visibilityProperty: true, opacityProperty: true })]).filter(([, ok]) => ok).map(([i]) => i)).catch(() => []);
      let fresh = []; let steps = 0; let end = []; let known = [];
      for (; steps < 5;) { // one step after the other, until something was sent or nothing new comes
        for (const [name, value] of Object.entries(c.fill || {})) {
          const field = await fieldOf(page, scope, name); const one = field.first(); if (await field.count()) missing.delete(name); const kind = await field.count() ? await field.first().evaluate((el) => `${el.tagName.toLowerCase()}:${el.type || ''}`) : ''; if (steps && !(await field.locator('visible=true').count())) continue; const wait = steps ? { timeout: 1500 } : {};
          if (kind.startsWith('select')) await one.selectOption(String(value), wait).catch(() => {}); else if (/:(checkbox|radio)$/.test(kind)) await one.check(wait).catch(() => {}); else await one.fill(String(value), wait).catch(() => {});
        }
        const before = await look(); const labels = await buttons.allInnerTexts().catch(() => []);
        if (!steps) await press(); else {
          const again = await send(); const [i] = await stands(again); const other = i === undefined ? (await stands(buttons)).find((n) => !known.includes(labels[n])) : undefined; if (i === undefined && other === undefined) break; // the button of the check, else one that came with this step
          if (!await (i === undefined ? buttons.nth(other) : again.nth(i)).click({ timeout: 3000 }).then(() => true, () => false)) break;
        }
        await settle(2000); known = labels; end = await look(); const came = end.filter((x) => !before.some((y) => y.t === x.t)); if (!steps || came.length) fresh = came;
        if (steps && !came.length) break; steps += 1; if (sent.length > emptyPosted || !came.length) break;
      }
      const text = (await page.evaluate(() => window.stardustRead.text(document.body))).toLowerCase(); const none = c.sends === false;
      const told = end.filter((x) => x.mark).map((x) => x.t).join(' '); const copied = none && said ? [...new Set(fresh.filter((x) => !x.label).flatMap((x) => sentencesOf(x.t)))].filter(said) : [];
      const unfilled = none && !told ? await page.locator(`${scope} :is(input:not([type=hidden],[type=submit],[type=button],[type=checkbox],[type=radio]), select, textarea)`).locator('visible=true').evaluateAll((els) => els.filter((e) => !e.value && !e.closest('[inert]')).map((e) => e.name || e.id || e.placeholder)).catch(() => []) : [];
      const v = judgeForm({ emptyRefused, emptyStatus, sent, emptyPosted, says: !c.successIncludes || text.includes(c.successIncludes.toLowerCase()), steps, told, copied, unfilled: unfilled.filter((n) => !(n in (c.fill || {}))) }, c);
      if (missing.size) v.detail = `${v.detail} · no such field in the form: ${[...missing].join(', ')}`;
      return { ...v, ...(none && !said && { detail: `${v.detail} · the source's page is not here (stardust/current/pages): not compared with its words` }), thirdParty };
    } finally { await ctx.setOffline(true).catch(() => {}); await ctx.close().catch(() => {}); } // nothing leaves with the page either
  },
  async 'video-plays'(c, { ctx, origin, films, feature }) {
    const first = await filmLook(c, ctx, origin, feature); const key = JSON.stringify(c); const plays = ({ at }) => films.played.set(key, { at: new Date().toISOString(), ...(at?.block && { block: at.block, code: filmCode(at.block), players: at.players }) });
    if (!first.refused) { if (first.pass) plays(first); return first; }
    const { player, words } = first.refused; const says = `${player.split('/')[0]} takes this machine for a robot ("${words}")`; const played = films.played.get(key);
    if (played && (!played.changed || (played.block === first.at.block && played.players.includes(player)))) return { ...first, pass: true, robot: true, detail: `played at ${played.at} with the same ${played.changed ? `film, player and block (${played.block}): what changed since is elsewhere` : 'documents and code'}; now ${says}` };
    const s = await films.source(c, player);
    if (s.words) return { ...first, pass: false, robot: true, person: true, detail: `${says}, on the source's page too, asked in the same session ("${s.words}"). Open ${c.path} in an ordinary browser and press play once` };
    if (!s.plays) return { ...first, pass: false, detail: `${says}. Nobody knows yet whether the source is refused too: ${s.why}` };
    const again = await filmLook(c, ctx, origin, feature); if (again.pass) { plays(again); return again; }
    return { ...again, pass: false, ...(again.refused && { onlyHere: c.path }), detail: `${says}, twice, and plays on the source's page: ${again.detail}` };
  },
  async 'consent-gate'(c, { ctx, origin }) {
    const { page, thirdParty } = await openPage(ctx, origin, c.path);
    await settle(4000);
    await page.close();
    const leaked = thirdParty.filter((t) => c.forbiddenHosts.some((h) => t.host.includes(h)));
    return { pass: leaked.length === 0, detail: leaked.length ? `fired before consent: ${[...new Set(leaked.map((t) => t.host))].join(', ')}` : `no request to ${c.forbiddenHosts.length} gated host pattern(s) before consent`, thirdParty };
  },
  async martech(c, { ctx, origin }) {
    const own = new URL(origin).host;
    if ((c.productionHosts || []).includes(own)) return { pass: true, detail: `skipped — ${own} is a production host; replay on the preview origin` };
    const page = await ctx.newPage();
    const hosts = new Set();
    try {
      await page.route('**/*', (route) => {
        const h = hostOf(route.request().url());
        if (!h || sameSite(h, own)) return route.fallback();
        hosts.add(h);
        return route.abort();
      });
      await goto(page, origin + c.path, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await settle(c.waitMs || 6000);
    } finally {
      await page.close();
    }
    return judgeMartechRequests([...hosts], c);
  },
  async 'no-page-errors'(c, { ctx, origin }) {
    const all = [];
    for (const p of c.paths) { const { page, errors } = await openPage(ctx, origin, p); await page.close(); all.push(...errors.map((e) => `${p}: ${e}`)); }
    return { pass: all.length === 0, detail: all.length ? all.slice(0, 3).join(' | ').slice(0, 200) : `none on ${c.paths.length} page(s)` };
  },
};

const featuresOf = (parity, contract) => [...(parity?.features || []), ...(contract ? [martechChecks(contract)] : [])];

/** Checks that answer a request themselves, or move the clock: what they saw says nothing about the service. */
const ANSWERED_HERE = ['form-flow', 'new-entry', 'by-date'];

const PART_MS = Number(process.env.STARDUST_PART_MS) || 60000; // so long one browser goes from feature to feature while others wait for one
/** Is the home page judged at this moment, by a check that lives? `file` = its record. It goes before every feature. */
const homeBusy = (file) => { const x = file && readJSON(file, null); if (!x || !x.pending || !x.by) return false; try { process.kill(x.by, 0); return true; } catch { return false; } };
const homeJudged = async (file) => { while (homeBusy(file)) await settle(2000); };
const word = (r) => (r.repair ? 'REPAIR' : r.pass ? 'PASS' : r.owner ? 'OWNER' : r.person ? 'LOOK ONCE' : 'FAIL');
/** What the film checks of one command share: when a film played with this build, the source's page of a path, and what its player said there. */
export function filmsOf({ report = null, code = null, origin = null, urlOf = () => null, codeOf = filmCode } = {}) {
  const same = !!code && report?._provenance?.code === code; const rows = report?._provenance?.origin === origin ? report.results : [];
  return { played: new Map(rows.filter((r) => r.pass && r.film && r.played && (same || (r.playedIn?.block && codeOf(r.playedIn.block) === r.playedIn.code))).map((r) => [r.film, { at: r.played, ...r.playedIn, changed: !same }])), looks: new Map(), urlOf };
}
const playedAt = (p) => p && { played: p.at, ...(p.block && { playedIn: { block: p.block, code: p.code, players: p.players } }) };
/** The code a film in this block plays with: the block, every block that it or a script names, the scripts. Other blocks and the shared styles are not in it. */
export function filmCode(block) {
  const js = (d) => (existsSync(d) ? readdirSync(d, { recursive: true }).filter((f) => /\.m?js$/.test(f)).map((f) => readFileSync(join(d, f), 'utf8')) : []); const names = new Set([block]);
  const add = (texts) => texts.forEach((t) => { for (const [, n] of t.matchAll(/(?:\.\.|\/blocks)\/([\w-]+)\//g)) if (existsSync(join('blocks', n))) names.add(n); }); add(js('scripts'));
  for (const n of names) add(js(join('blocks', n))); // a Set goes on with what is added on the way
  return buildDigest('', ['head.html', 'scripts', ...[...names].sort().map((n) => join('blocks', n))]);
}

/** One check takes this long at most, twice what a slow one needs. A page that is busy for ever answers nothing, and most questions to it have no end of their own. */
const CHECK_MS = Number(process.env.STARDUST_CHECK_MS) || 240000;
const inTime = (run) => { let timer; const end = new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error('late'), { late: true })), CHECK_MS); }); run.catch(() => {}); return Promise.race([run, end]).finally(() => clearTimeout(timer)); };

/**
 * replay every check of every feature; returns results with per-check third-party statuses. `enough()` is asked before every feature but the first: true =
 * the others are left for another call, in `session.left`, whose first browser session gets the cookies of this one (`session.state`), as if it went on. One asked for clean stays clean.
 */
export async function replay({ enough = () => false, session = {}, origin, parity, contract = null, authHeader = null, headed = false, watch = null, instead = [], browser: shared = null, films = filmsOf(), said = saidBySource('stardust/current/pages') }) {
  const features = featuresOf(parity, contract); const takes = [];
  const browser = shared || await openBrowser({ mode: 'plain', launchOptions: { headless: !headed } });
  const used = { hosts: [] }; const open = []; session.left = [];
  const context = async (more) => { const c = await newContext(browser, { viewport: { width: 1440, height: 900 }, ...more }); open.push(c); services.set(c, used); await attachOriginAuth(c, origin, authHeader); await uncounted(c, origin); for (const f of instead) await c.route((u) => u.href.split('?')[0] === `${origin}/${f.file}`, (r) => r.fulfill({ body: f.body, contentType: f.type })); await c.addInitScript(readDeep); if (watch) takes.push(await watchOutside(c, watch)); return c; };
  let ctx = await context(session.state && { storageState: session.state }); const fresh = () => context({ serviceWorkers: 'block' }); // a worker's requests cannot be caught
  const results = []; const source = async (c, player) => { const key = player + c.path; if (!films.looks.has(key)) films.looks.set(key, (async () => { const url = films.urlOf(c.path); if (!url) return { why: 'the source is not known (--source <url>)' }; const own = await newContext(browser, { viewport: { width: 1440, height: 900 } }); return onSource(own, url, player, c.sourceTrigger || []).finally(() => own.close().catch(() => {})); })()); return films.looks.get(key); };
  for (const [i, f] of features.entries()) {
    if (i && enough()) { session.left = features.slice(i); session.state = await ctx.storageState().catch(() => undefined); break; }
    for (const c of f.checks || []) {
      const t0 = Date.now(); used.hosts = hostsNamed(f, c);
      const runner = RUNNERS[c.type];
      let r;
      if (!runner) r = { pass: false, detail: `unknown check type "${c.type}"` };
      const asked = []; const take = (made) => { asked.push(...takes.flatMap((t) => t()).map((x) => ({ ...x, feature: f.id, made }))); }; // what a check answers itself is made up; before that it can call real()
      if (runner) { try { r = await inTime(runner(c, { ctx, origin, fresh, feature: f, real: () => take(false), said, films: { played: films.played, source } })); } catch (e) {
        r = { pass: false, detail: e.late ? `no end after ${Math.round(CHECK_MS / 1000)} s: the page stopped answering while it was used (a loop without an end?), or it never comes to rest` : coverOf(e.message) ? `error: could not be pressed, ${coverOf(e.message)} lies over it` : `error: ${String(e.message).slice(0, 140)}` };
        if (e.late) { take(false); takes.length = 0; await Promise.all(open.splice(0).map((x) => x.close().catch(() => {}))); ctx = await context(); } // its pages would stay busy beside the next check
      } }
      if (wasAnswered(c)) r.detail = `${r.detail} · cookie question answered first`;
      take(ANSWERED_HERE.includes(c.type)); if (takes.length > 1) takes.length = 1;
      results.push({ feature: f.feature, id: f.id, class: f.class, status: f.status, type: c.type, pass: !!r.pass, detail: r.detail, thirdParty: summarize(r.thirdParty || []), ms: Date.now() - t0, environmentLimit: f.environmentLimit || null, ...(r.mine && { mine: true }), ...(r.person && { person: true }), ...(r.onlyHere && { onlyHere: r.onlyHere }), ...(r.robot && { robot: true }), ...(r.told !== undefined && { told: r.told }), ...(c.type === 'video-plays' && r.pass && { film: JSON.stringify(c), ...playedAt(films.played.get(JSON.stringify(c))) }), ...(watch && { asked: c.type === 'martech' ? [] : asked }) });
      console.error(`[dynamics-check] ${word(r)} ${f.feature} · ${c.type} — ${r.detail}`);
    }
  }
  if (shared) await ctx.close().catch(() => {}); else await browser.close().catch(() => {});
  return results;
}

/** What a feature that loads from another host does in one more round: its checks that use it, and its pages without one are only loaded. Pure. */
export function roundOf(f, seenOn = null) {
  const paths = [...new Set((f.checks || []).flatMap((c) => c.path || c.paths || []))]; if (!paths.length && seenOn) paths.push(seenOn);
  const use = (f.checks || []).filter((c) => !ANSWERED_HERE.includes(c.type) && !PASSIVE.includes(c.type));
  return { ...f, checks: [...use, ...paths.filter((p) => !use.some((c) => c.path === p)).map((path) => ({ type: 'load', path }))] };
}

/** Our path of a page of the source. */
const herePath = (url) => { try { const p = deliveredUrl(new URL(url).pathname.toLowerCase()).replace(/(.)\/$/, '$1'); return documentUrl('content', p) ?? p; } catch { return null; } };

/**
 * --require-operated: the other hosts. What fails on the published host only is used there once more with the code files of now in place of the old copies its cache still
 * gives (old-copy.mjs): works then = the row names file and time and fails nothing, the pages are judged on the preview. Every page once; then every feature with `outside` is used once more on `origin` and twice on the other host, side by
 * side. Adds its rows to `results`, and hands the owner the checks that failed because a service refused our address.
 */
async function otherHosts({ turn = (fn) => fn(), origin, live, watch, state, parity, contract, results, authHeader, headed, films }) {
  const from = watch.source;
  const covered = readJSON('stardust/rollout/coverage/pages.json', { pages: [] }).pages.map((p) => herePath(`http://x${p.path}`));
  const paths = [...new Set(covered.length ? covered : (state.pages || []).filter((p) => p.url && !p.duplicateOf).map((p) => herePath(p.url)))].filter(Boolean);
  const had = results.length; const fail = (type, detail) => results.push({ feature: 'other hosts', type, pass: false, detail, thirdParty: '', ms: 0 });
  if (!from) fail('old-address', 'the source is not known: --source <url>, or site.originUrl in stardust/state.json');
  if (!paths.length) fail('every-page', 'no page list: stardust/state.json names no pages');
  const on = (o, round) => ({ where: o === live ? 'live' : 'preview', round }); const seen = results.flatMap((r) => (r.asked || []).map((x) => ({ ...x, ...on(origin, 1) })));
  const looked = (state.pages || []).filter((p) => p.url && p.slug && !p.duplicateOf).map((p) => ({ path: herePath(p.url), looks: looksOf('stardust/replica/gates', p.slug) })).filter((p) => p.looks.length > 1).map((p) => ({ path: p.path, values: changing(p.looks) })); const pages = looked.filter((p) => p.values.length);
  const look = await turn(() => lookAtPages({ origin, paths, authHeader, headed, ...watch, keep: pages.map((p) => p.path) })); const fixed = parity?.fixed || [];
  results.push(...judgeChanging({ pages: pages.map((p) => ({ ...p, html: look.documents.get(p.path) })), features: parity?.features, fixed }).map((r) => ({ thirdParty: '', ms: 0, ...r })));
  results.push({ feature: 'numbers that change', type: 'looks-compared', pass: true, thirdParty: '', ms: 0, detail: `${looked.length} page(s) with two or more frozen looks, ${pages.length} with a changing number. NOT SEEN, look yourself: a number equal in all looks or of one digit, two small ones like "1 / 5", one hidden at a width, a price or date that changes by the day` }); seen.push(...look.seen.map((x) => ({ ...x, ...on(origin, 1) })));
  if (look.closed.length) fail('every-page', `${look.closed.length} page(s) could not be looked at: ${look.closed.slice(0, 8).join(', ')}`);
  const features = (parity?.features || []).filter((f) => !/^decided-out/.test(f.status || '')); const outside = features.filter((f) => (f.outside || []).length);
  for (const r of formsOfOthers(outside, look.forms)) { const i = results.findIndex((x) => x.id === r.id && x.type === 'operated'); if (i >= 0) results.splice(i, 1); results.push({ thirdParty: '', ms: 0, ...r }); } // seen in its frame: no more can be done here
  const tried = [`${on(origin, 1).where} 1`];
  const uses = sourceUses('stardust/current/pages'); const owners = (r) => { if (r.mine) return false; const f = outside.find((x) => x.id === r.id); return (r.asked || []).some((x) => (f?.outside || []).some((o) => o.host === x.host && byOwner(x, o.kind, { source: from, uses }))); };
  const prove = errorsProved({ sourceOf: films.urlOf, headed, turn });
  await prove([...seen, ...results.flatMap((r) => r.asked || [])]); for (const r of results) if (!r.pass && owners(r)) r.owner = true;
  const only = (f) => (results.some((r) => r.id === f.id && (r.owner || r.robot)) ? { ...f, checks: (f.checks || []).map(({ path }) => ({ type: 'load', path })) } : f); // refused already: its checks would only wait
  const again = outside.map((f) => roundOf(only(f), seen.find((x) => f.outside.some((o) => o.host === x.host))?.page));
  const rounds = outside.length ? [on(origin, 2), ...(live && live !== origin ? [on(live, 1), on(live, 2)] : [])] : [];
  const known = [...new Set((contract ? martechChecks(contract).checks : []).flatMap((c) => [...(c.forbiddenHosts || []), ...(c.expect || []).flatMap((e) => e.hosts)]))];
  const measuring = []; for (const h of new Set(features.flatMap((f) => (f.outside || []).map((x) => x.host)))) if (h && await measures(h)) measuring.push(h);
  const judge = (asked) => judgeOutside({ seen: asked, features, known, measuring, inCode: measuring.length ? measuringInCode(deliveredCode(), known) : undefined, source: from, tried, uses }).map((r) => ({ thirdParty: '', ms: 0, ...r }));
  if (rounds.length) { // side by side in one browser: one after the other they took most of this command's time
    console.error(`[dynamics-check] features with another host once more: ${rounds.map((r) => `${r.where} ${r.round}`).join(', ')}`);
    const play = (list, instead = []) => turn(async () => { const browser = await openBrowser({ mode: 'plain', launchOptions: { headless: !headed } }); return Promise.all(list.map((at) => replay({ origin: at.where === 'live' ? live : origin, parity: { features: again }, authHeader, headed, watch, browser, films, instead }))).finally(() => browser.close().catch(() => {})); });
    const made = await play(rounds); await prove(made.flat().flatMap((r) => r.asked)); tried.push(...rounds.map((at) => `${at.where} ${at.round}`));
    const asked = (l, where) => rounds.flatMap((at, i) => (where && at.where !== where ? [] : l[i].flatMap((r) => r.asked.map((x) => ({ ...x, ...at })))));
    const wrong = (l, where) => [...rounds.flatMap((at, i) => ((where && at.where !== where) || at.where !== 'live' ? [] : l[i].filter((r) => !r.pass && !r.robot && !owners(r)).map((r) => `${r.feature} (${r.type})`))), ...judge([...seen, ...asked(l, where)]).filter((r) => !r.pass && !r.owner).map((r) => `${r.feature} (${r.host || r.type})`)];
    const before = new Set(wrong(made, 'preview')); const there = [...new Set(wrong(made))].filter((x) => !before.has(x)); const old = there.length && live && live !== origin ? await oldCopies({ live, origin, headers: authHeader ? { authorization: authHeader } : {} }) : [];
    if (old.length) {
      console.error(`[dynamics-check] ${sayOld(old)}: the features once more there, with the files of now`); const now = await play(rounds.filter((at) => at.where === 'live'), old); await prove(now.flat().flatMap((r) => r.asked)); const next = rounds.map((at, i) => (at.where === 'live' ? now.shift() : made[i]));
      if (!wrong(next).some((x) => !before.has(x))) { made.splice(0, made.length, ...next); results.push({ feature: 'published host', type: 'old-copy', pass: true, thirdParty: '', ms: 0, old: old.map(({ file, until }) => ({ file, until })), detail: `${sayOld(old)}. With the files of now this works there as on the preview: ${there.slice(0, 5).join(', ')}` }); }
    }
    rounds.forEach((at, i) => { for (const r of made[i]) { seen.push(...r.asked.map((x) => ({ ...x, ...at }))); if (!r.pass) results.push({ ...r, type: `${r.type} (${at.where} ${at.round})`, owner: owners(r) }); } });
  }
  results.push(...judge(seen));
  const refused = outside.flatMap((f) => f.outside.flatMap((o) => seen.filter((x) => x.host === o.host && (!x.feature || x.feature === f.id) && byOwner(x, o.kind, { source: from, uses })).map((x) => ({ f, o, page: x.page, url: x.url, own: x.feature === f.id, base: x.where === 'live' ? live : origin }))));
  const repair = await turn(() => withoutData({ origin, features: outside.filter((f) => !refused.some((x) => x.f === f)), seen, authHeader, headed })); const links = refused.length ? await turn(() => linkInstead({ due: contentsOf(refused), authHeader, headed })) : [];
  results.push(...[...repair, ...links].map((r) => ({ thirdParty: '', ms: 0, ...r })));
  for (const x of results.filter((r) => r.type === 'outside' && r.owner)) for (const r of results) if (r.id === x.id) r.status = `${x.kind}, does not load from the new address`;
  for (const r of results.slice(had)) console.error(`[dynamics-check] ${word(r)} ${r.feature} · ${r.type} — ${r.detail}`);
}

/** The report's part for the owner, services that refuse our address first, then those that depend on the place. Pure. */
export function ownerPart(results, fixed = []) {
  const l = results.filter((r) => r.type === 'outside' && r.allow && (r.owner || r.pass)); const old = fixed.filter((f) => !byWidth(f)); const silent = results.filter((r) => r.type === 'form-flow' && r.told !== undefined); const tags = results.filter((r) => r.type === 'tags').flatMap((r) => ownerTags(r, r.host)); if (!l.length && !old.length && !silent.length && !tags.length) return [];
  return ['## For the owner', '', ...tags.map((t) => `- ${t}`), ...l.sort((a, b) => !!b.owner - !!a.owner || !!b.place - !!a.place).map((r) => `- **${r.feature}**: ${r.detail}. ${r.owner ? 'NOT DONE until this is allowed' : r.place ? 'NOT CERTAIN for every visitor until this is allowed' : 'It works on these hosts; the final domain could not be tried'}: ${r.allow}`),
    ...old.map((f) => `- **Written down, gets old**: "${f.value}" on ${[f.on].flat().join(', ')}. On the source it comes from ${f.source}`),
    ...silent.map((r) => `- **${r.feature}**: sends nothing until it gets an address. ${r.told ? `At its end the visitor reads: "${r.told}"` : 'It does NOT tell the visitor so'}`), ''];
}

/** The report's part on what is still ours to repair, and fails nothing. Pure. */
export const repairPart = (results) => { const l = results.filter((r) => r.repair); return l.length ? ['## Ours to repair, still open', '', ...l.map((r) => `- **${r.feature}**: ${r.detail}`), ''] : []; };

/** The report's part on numbers the run says are the page's own, another one at another width. Pure. */
export const widthPart = (fixed = []) => { const l = fixed.filter(byWidth); return l.length ? ['## Numbers that differ by width', '', 'The run says so, no check has proved it. They do not get old.', '', ...l.map((f) => `- "${f.value}" on ${[f.on].flat().join(', ')}`), ''] : []; };

/** The report's part for whoever opens the site once: what a service hides from every machine, on the source too. Pure. */
export const personPart = (results) => [['## A person has to look once', results.filter((r) => !r.pass && r.person)], ['## A person has to send once', results.filter((r) => r.sendOnce)]].flatMap(([title, l]) => (l.length ? [title, '', ...l.map((r) => `- **${r.feature}**: ${r.detail}`), ''] : []));

/* ---------------------------------------------------------------- cli ---- */
if (process.argv[1] && process.argv[1].endsWith('dynamics-check.mjs')) {
  // --help prints this file's usage header, so an agent never reads the source to learn the flags.
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    const src = readFileSync(new URL(import.meta.url), 'utf8');
    const header = src.match(/\/\*\*[\s\S]*?\*\//);
    console.log(header ? header[0].replace(/^\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim() : 'no usage header');
    process.exit(0);
  }
  const origin = (arg('origin') || '').replace(/\/$/, '');
  if (!origin) { console.error('usage: dynamics-check.mjs --origin <published origin> [--parity stardust/dynamics/parity.json]'); process.exit(2); }
  const jobFile = ['../../stardust/scripts/own-job.mjs', '../stardust/own-job.mjs', './stardust/own-job.mjs'].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u));
  if (flag('require-operated') && jobFile) { const j = await import(jobFile.href); if (j.notHere('features')) process.exit(j.NOT_STARTED_EXIT); }
  const parityFile = arg('parity', 'stardust/dynamics/parity.json');
  const contractFile = arg('contract') || (existsSync(DEFAULT_CONTRACT) ? DEFAULT_CONTRACT : null);
  const contract = contractFile ? readJSON(contractFile) : null;
  const parity = readJSON(parityFile, contract ? { features: [] } : undefined);
  const live = arg('live') ? String(arg('live')).replace(/\/$/, '') : /\.aem\.(page|live)$/.test(origin) ? origin.replace(/\.aem\.page$/, '.aem.live') : null;
  const deliver = flag('require-operated'); const authHeader = resolveAuthHeader(); const headed = flag('headed'); const state = readJSON('stardust/state.json', {});
  const watch = deliver ? { ours: [origin, live].filter(Boolean).map(hostOf), source: hostOf(arg('source') || state.site?.originUrl) || null } : null;
  const build = deliver ? buildDigest(parityFile) : null; const code = codeNow(); const out = arg('out', 'stardust/qa'); const source = arg('source') || state.site?.originUrl || null;
  const urlOf = (path) => (state.pages || []).find((p) => p.url && !p.duplicateOf && herePath(p.url) === herePath(`http://x${path}`))?.url || (source ? new URL(path, source).href : null); const films = filmsOf({ report: readJSON(join(out, 'dynamics-report.json'), null), code, origin, urlOf });
  // one browser at a time, in the queue of the page checks (replica/run-queue.mjs) where that skill is here: both can run beside each other
  const queue = ['../../replica/scripts/run-queue.mjs', '../replica/run-queue.mjs'].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u)); const { withBrowser, waiting = () => 0 } = queue ? await import(queue.href) : { withBrowser: (fn) => fn() };
  const inTurn = (fn) => withBrowser(fn, { slots: Number(process.env.STARDUST_MAX_BROWSERS) || 3, told: ({ waited }) => { if (waited >= 1) console.error(`[dynamics-check] waited ${waited} s for a browser: a page check had them all`); } });
  // no browser is held from the first feature to the last while pages wait for one: after a minute, with --open after each feature, the pages go first
  const missing = (f) => [...(notOperated([f]).length && !framedForm(f) ? [`no check uses it (${(f.checks || []).map((c) => c.type).join(', ') || 'none'})`] : []), ...(notGoneThrough([f]).length ? ['a form that is not connected yet, and no form-flow check goes through it'] : []), ...notUpdated([f]).map((x) => x.why)];
  const open = flag('open'); let stopping = false; const note = (features, rows, more) => writeJSON(USED, noteUse(readJSON(USED, {}), features, rows, { origin, code, at: new Date().toISOString(), ...more }));
  if (open) process.on('SIGTERM', () => { stopping = true; setTimeout(() => process.exit(143), 5000).unref(); });
  const inParts = async (features) => {
    const rows = []; const session = {};
    for (let left = features; left.length && !stopping;) {
      await homeJudged(arg('home')); if (stopping) break;
      const mine = left; let from = 0; const part = await inTurn(() => { from = Date.now(); return replay({ origin, parity: { features: mine }, authHeader, headed, watch, films, session, enough: () => stopping || (open ? waiting() > 0 || homeBusy(arg('home')) : Date.now() - from > PART_MS && waiting() > 0) }); });
      left = session.left; if (stopping) break; // its browser was closed under it: that says nothing about a feature
      rows.push(...part); if (open) note(mine.slice(0, mine.length - left.length), part, { missing });
    }
    return rows;
  };
  if (open) { // the note is all it writes: no report, and no answer about the build
    const due = featuresDue(parity.features || [], readJSON(USED, {}), { origin, code: flag('again') ? null : code }); await inParts(due); const used = readJSON(USED, {}); const bad = due.filter((f) => { const u = used[f.id || f.feature]; return u && !u.pass && !u.person; });
    console.error(`[dynamics-check] ${due.length} feature(s) never used or failed, ${bad.length} of them do not work → ${USED}`); process.exit(stopping ? 143 : bad.length ? 1 : 0);
  }
  // before the pages are loaded: what changes meanwhile was not judged
  const results = await inParts(featuresOf(parity, contract)).catch(stopOnSetupError);
  if (deliver) {
    const fail = (f, type, detail) => results.push({ feature: f.feature, id: f.id, class: f.class, status: f.status, type, pass: false, detail, thirdParty: '', ms: 0, environmentLimit: f.environmentLimit || null });
    for (const f of notOperated(featuresOf(parity, null))) fail(f, 'operated', `no check uses it (${(f.checks || []).map((c) => c.type).join(', ') || 'none'})`);
    for (const f of notGoneThrough(featuresOf(parity, null))) fail(f, 'form-flow', 'a form that is not connected yet, and no form-flow check goes through it: what does it tell the visitor at the end?');
    for (const { f, why } of notUpdated(featuresOf(parity, null))) fail(f, 'updates', why);
    await otherHosts({ turn: inTurn, origin, live, watch, state, parity, contract, results, authHeader, headed, films });
    if (state.flow === 'replica' && !contract && source) { const row = await inTurn(() => checkTags({ origin, source, authHeader, headed })); if (row) { results.push(row); console.error(`[dynamics-check] ${word(row)} ${row.feature} — ${row.detail}`); } }
    for (const r of results) { delete r.asked; delete r.mine; }
  }
  note(parity?.features || [], results);
  const pass = results.filter((r) => r.pass).length; const owner = results.filter((r) => !r.pass && r.owner).length; const person = results.filter((r) => !r.pass && !r.owner && r.person).length; const failed = results.length - pass - owner - person;
  const features = featuresOf(parity, contract);
  const md = [
    `# Dynamics parity check — ${origin} — ${new Date().toISOString()}`, '',
    `Replayed ${results.length} checks over ${features.length} features · pass ${pass} · fail ${failed}${owner ? ` · ${owner} wait for the owner` : ''}${person ? ` · ${person} a person has to look at once` : ''}${repairPart(results).length ? ` · ${results.filter((r) => r.repair).length} of ours to repair, listed` : ''}. Flows, not presence.`, '',
    ...ownerPart(results, parity?.fixed), ...repairPart(results), ...personPart(results), ...widthPart(parity?.fixed),
    '| feature | class | status | check | result | detail | third-party requests |', '|---|---|---|---|---|---|---|',
    ...results.map((r) => `| ${r.feature} | ${r.class} | ${r.status || ''} | ${r.type} | ${word(r)} | ${String(r.detail).replace(/\|/g, '/')} | ${r.thirdParty} |`),
    '', '## Features without checks', '',
    ...features.filter((f) => !(f.checks || []).length).map((f) => `- ${f.feature} (${f.class}) — ${f.status}${f.owner ? ` · owner: ${f.owner}` : ''}${f.environmentLimit ? ` · environment limit: ${f.environmentLimit}` : ''}`),
  ];
  writeText(join(out, 'dynamics-report.md'), md.join('\n'));
  writeJSON(join(out, 'dynamics-report.json'), { _provenance: provenance('check', { origin, parity: parityFile, code, ...(deliver && { live, operated: true, build }), ...(contractFile && { contract: contractFile }) }), results });
  console.error(`[dynamics-check] ${pass}/${results.length} pass${owner ? `, ${owner} wait for the owner (the report says what to allow)` : ''}${person ? `, ${person} a person has to look at once` : ''} → ${join(out, 'dynamics-report.md')}`);
  process.exitCode = failed ? 1 : 0; // set first: the unref'd timer below never fires once nothing else is open
  setTimeout(() => process.exit(), 200).unref();
}
