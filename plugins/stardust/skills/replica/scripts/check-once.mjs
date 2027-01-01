#!/usr/bin/env node
/* eslint-disable no-restricted-syntax, no-await-in-loop, no-console, object-curly-newline, max-len */
/**
 * skills/replica/scripts/check-once.mjs — one quick check of a page at every gate width; where it flags one, it
 * says where the page differs.
 *
 * Quick, every page × width: gate-all's pixel and height criteria (no element probes, --skip-existing: a passed page
 * is measured again only when its inputs change), then one shared browser loads each build page and reads its
 * horizontal overflow and its visible text against the frozen reference's live snapshot. Where that passes at every width, every
 * action of the page is used at 1440 and 360 and what each does compared with the live page's record (actions-use.mjs,
 * actions-compare.mjs), or owed until the last check (actsDue, settle).
 * Flagged pages: the pixel record's offset steps and worst bands, without another load. `detail`, on demand, for one page and width:
 * content-presence against the same snapshot (missing, hidden, moved, clipped elements).
 *
 * A page is finished before the next ones are started, and its result is written then (gates/check[-prototype]/pages/
 * <slug>.json): a stopped job keeps them, and concurrent --only runs do not overwrite each other. A page whose check
 * began and did not end is `pending` and passes nowhere. summary.json is rebuilt from the pages: the last check; each verdict before it stands in log.jsonl (step verdict). Every browser takes a
 * place in the project's one queue (run-queue.mjs).
 */
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { appendFileSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { QUEUE, lanes, machineLog, withBrowser } from './run-queue.mjs';
import { endAll, familyOf } from './run-capped.mjs';
import { comesAndGoes, elementsOf, minority, nameOf, newLoad } from './page-states.mjs';
import { ONCE_MORE, RULES, UNUSED, bothSay, compareActions, headerOnce, livesOwn, menuOf, notCome, pressItems, sayAction, sayNotCome, tellNotes, withHeader, withoutHeader } from './actions-compare.mjs';
import { ACTIONS_VERSION, ACTION_LIMIT_MS, ACTION_WIDTHS, MORE_LOADS, apartOf, barredOf, heldOf, joinRecord, missingOf, recordActions, useOwed } from './actions-use.mjs';
import { CHOICES_MS, judgeChoices, tryChoices, worthALoad } from './choices.mjs';
import { watchScript, withAnswers } from './actions-in-page.mjs';
import { clockArg, clockScript, clockZone, turnRepairs, turning, untried } from './capture-clock.mjs';
import { brokenNotes } from './capture-broken.mjs';
import { MOVE_WIDTHS, emptyItems, moveNotes, moveProblems } from './capture-moves.mjs';
import { homePath } from './open-work.mjs';
import { beforeOf, command, judgedNow, leftOf, me, released, releasedLine } from './stopped.mjs';
import { sameButComments } from './same-code.mjs';
import { answersNow, judged as judgedUnseen, stateOf, stillAnswered } from './not-seen.mjs';
import { judgeOurs, openToWatch, placesOf, seenFile, stillItems, stillReasons, unsettled, watchLivePlaces, watchOurPlaces } from './designs.mjs';
import { errorLines, errorTexts, errorWidths, waitFrom } from './error-page.mjs';
import { driftHint, exactInPage, exactOf, exactOurs, heightLine, stepHint, stepsOff } from './drift.mjs';
import { hardSpaces, spacesLine } from './hard-spaces.mjs';
import { followRepairs, onlyOurs, stoodStill, topLost } from './capture-follow.mjs';
import { leftFiles, leftLine, readRecord as fileRecord, recordOrNone } from './site-files.mjs';
import { cardRepairs, deadPictures, kindsPlaces, overFaults, overKinds, overLine, overLink, overRepairs, pressKinds, shortLayers } from './card-links.mjs';
import { dayLines, dayRepairs, lookAllDay, readsHour } from './day-designs.mjs';
import { laterRepairs, lookLater, readsToday } from './day-later.mjs';
import { FONTS_DIR, SHEETS_DIR, sheetsKept } from './live-sheets.mjs';
import { headRepairs, headsInPage, lostHeads } from './reader-heads.mjs';
import { checkStarts, handNow, wasSaid } from './by-hand.mjs';
import { FILE as FAILING, trimRows } from './failing-rows.mjs';
import { brokenFeatures, featureRepairs, featuresBeside } from './features-beside.mjs';
import { leavers } from './gone.mjs';
import { remind } from './records-safe.mjs';
import { captures, verdicts } from './true-counts.mjs';
import { frameLine, readSide, savedPage, STOOD_STILL } from './page-file.mjs';
import { drawingsInPage, fieldProblems, fieldsInPage, photoProblems } from './drawings.mjs';
import { anchorsInPage, asksStill, linksOf, targetsApart, wordlessLine } from './link-names.mjs';
import { readPng } from './png-fast.mjs';
import { hasPicture, keepPacks, loose, packed, picture, roomLine } from './live-pictures.mjs';
import { recover, send } from './picture-store.mjs';
import { copyHint, heightHint, heights, livePictures, pictureRepairs, picturesInPage, savedLists, tooFewPixels, wideRepairs } from './picture-size.mjs';
import { liveMarks, markRepairs, marksInPage } from './menu-mark.mjs';
import { FIRST_WIDTHS, firstInPage, firstRepairs } from './first-picture.mjs';
import { askReach, savedReach, toAsk, unreached } from './menu-reach.mjs';
import { jumpRepairs, jumpsInPage, LEAST, watchSections } from './page-jumps.mjs';
import { keepPoints, placesLine, pointIn, pointsHere } from './served-from.mjs';
import { dataRepairs, kindsIn, searchDataInPage } from './search-data.mjs';
import { acting, changedFiles, filesAsked, INDEX, isAsked, noted, noteOf, sumOf, youngLine } from './asked.mjs';
import { asWhole, changingText, forget, keep as keepState, poorer, stateText, statesOf, swap } from './other-state.mjs';
await import(new URL('../../stardust/scripts/printed.mjs', import.meta.url)).catch(() => import(new URL('../stardust/printed.mjs', import.meta.url))).then((m) => m.count(import.meta.url), () => {}); // how much this call prints

const HERE = dirname(fileURLToPath(import.meta.url));
const SNAPSHOTS = ['../../diff/scripts/live-snapshot.mjs', '../diff/live-snapshot.mjs'].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u)); const { SNAPSHOT_SCHEMA = null } = SNAPSHOTS ? await import(SNAPSHOTS.href) : {};
export const WIDTHS = [360, 768, 1024, 1440, 2560];
export const HEIGHT_TOL = 0.01; // of the live page's height: the page's own height and the sum of its offsets
export const GATES = 'stardust/replica/gates';
export const OVERFLOW_TOL = 4; // px; scrollWidth and the viewport are integers (gate.sh's tolerance)
const AGAIN_MAX = 2; // more live loads of a page × width whose picture contradicts the other widths
export const LOOKS_MAX = 2; // looks at the live page for one page and width in a run
export const REPLACE_MAX = 2; // how often `recheck` may take a newer live page as the reference of one page × width
export const MORE_LOOKS = 3; // further looks at a live page whose height differs from the build's
export const EVERYWHERE = 3; // not where the height is wrong at so many widths: a layout that comes by chance comes at one
export const FITTED_MAX = 20; // px: a width range this narrow around a gate width is a rule for the check, not for visitors
export const TINT = 2; // colour distance (CIE76) above which a flat area counts as different; pixelmatch alone passes a footer 12 % too bright
const FREEZE_BEAT_MS = 900000; // a freeze that finished no capture for this long is not running
const AHEAD = 4; // pictures taken that may wait for their comparison, besides those being taken
const LIVE_LOADS = 2; // loads of the source site at once, whatever is running: it is visited slowly
export const ALONG_MAX = 30; // pages never judged that one check with --only takes along before a third round
export const ROUNDS = 3; // failed rounds of a page at one width before it is set aside
export const READ_LIMIT_MS = Number(process.env.STARDUST_READ_LIMIT_MS) || 30000; // for one page read once, loading included: normal ones take 2 to 5 s, five in a row with their wait for a browser at most 27 s
export const MASK_MAX = 10; // % of a page's rows that may be masked as varying by themselves

export const HELP = `check-once — one quick check per page at every gate width; it says where a flagged page differs

Usage: node check-once.mjs [check] [options]            (project root; through run-bg.mjs)
       node check-once.mjs freeze [--only <slug,…>] [--stage prototype]
       node check-once.mjs recheck [<slug> --width <px>]
       node check-once.mjs detail <slug> --width <px>
check: exit 0 every page passes, 2 a page is flagged, left out or owes its actions, 1 error
  --only <slug,…>        these pages (default: every delivered page and, with --eds-host, every other one whose document is in content/)
  --eds-host <host>      the preview host (https://main--<site>--<org>.aem.page): record-delivery.mjs compares the live one
  --stage prototype --proto-base <url>   the served prototypes instead of delivered pages
  --widths <px,…>        ${WIDTHS.join(',')}
  --threshold <pct>      1       aligned pixels that may differ
  --state <file> --coverage <file> --consent <sel> --dismiss <sel,…> --no-dismiss --locale <tag>   as gate-all
  --again                the pages set aside after ${ROUNDS} failed rounds, one last time
  --detail-max <n>       12      failing pictures whose places are printed (offset steps, worst bands), worst first, one per template before a second
  --no-detail            print none
  --max-browsers <n>     3       (or STARDUST_MAX_BROWSERS) for all checks, captures and second looks of the project together
freeze: capture the live side of every page of state.json at every width, one capture each, the home page and then the first page of every
  type before the others. The same load records what a visitor can use: actions/record.md beside the reference, with pictures. Start it in the background when the
  roster is known; check reuses it and only then does no page wait for the live site. exit 2 = a page not frozen. A width that shows a text the
  other widths of the page do not, or lacks one, is loaded again, ${AGAIN_MAX} times at most (check/frozen-again.json), before the page is judged.
  A page that names another host (canonical, og:url) than the site's others, or says another e-mail address, phone number or title than its other widths, came
  from a sister site on the same server: asked for again after all others, never used in silence. What stays open or differs: stardust/current/other-site.json
recheck: is the difference the live page's own? Captures the live page again and compares it with the frozen reference;
  when they disagree a third capture decides. Its actions are recorded again only where one of ours fails. Without <slug>: every page × width that failed and has not had its second
  look. check does it by itself, after it has measured, where a page fails again: call it only when a difference looks like
  the live page's own.
  Rows that differ are masked (at most ${MASK_MAX} % of the page) from then on; strings the live page no longer shows stop counting; a page
  that changed as a whole becomes the new reference (at most ${REPLACE_MAX} times). A page that loads in two states by chance: both loads are kept, and
  ours, whole, may be right against either, by the same limits; ${LOOKS_MAX} looks at most, one a round, and summary.md names what differs. Then run check. Exit 0 the live page changed,
  2 it did not: the difference is in the build. Nothing else excuses a page: no reason, no residual, no override.
detail: loads one failing page at one width and lists, part by part, what the live page has and ours has not, the other way
  round, or elsewhere: headings, links, buttons, counts of texts and images. For a page whose check does not say why it fails. Judges nothing
Passes when, at every width: ≤ threshold, height within ${HEIGHT_TOL * 100} %, no overflow over ${OVERFLOW_TOL} px, no missing, changed or
  cut-off text, every link to the page it goes to on the live site, every image with its alt text, and at ${ACTION_WIDTHS.join(' and ')} px every
  action does what it does on the live page: menus, tabs, filters, sliders, dialogs, players (what opens, its words, links and place; that it closes), and
  ours has none with words on it that the live page does not show at that width. No form is
  sent. At most ${ACTION_LIMIT_MS / 1000} s a page and width, twice that where the menus are used: what was not reached is used again, alone, in another ${ACTION_LIMIT_MS / 1000} s; what is left then is no fault and no pass: the page stays open
  (where the live page's time was over, ours has up to twice the time, to try as many). What the live page had no time for is named in a note.
A stopped check keeps what it judged: the same command again does the rest. Order: a home page never judged, one page of every type
  without a result, then a changed home page, then in turn a
  changed page and one never judged, then third rounds, then the rest. With --only too: before a second round one page of every
  such type comes along, before a third every page never judged (${ALONG_MAX} a check), where its document and live pictures are here;
  nobody with the home page alone while another check works. A home page that failed is named at once in a line NOW, also
  while its live page is still looked at for another layout: a new check of it ends those looks, and the round counts.
A page without live pictures at one of the widths is left out: neither passed nor failed. Only freeze captures them.
A picture of our page that was not done in time, or whose browser died, is taken once more, alone. Lost again, the page is not judged:
  no pass and no round; the same command takes it again. Lost in the next check too, with the page unchanged, it is a failed round.
A film that plays by itself is a plain area in the picture; the film (address, file or running time), its place and its size are compared.
Code: a page is judged only with the scripts and styles that are here. Where the live host still hands out older ones from its
  cache (up to two hours), they are cleared; where that is refused, a page that passed is loaded with the files its origin
  has now, and any other is not judged.
What a page says (texts, links, names, what is cut) is read in the load that takes its picture, and once more in a load
  of its own only where a text of the live page is not there. Its actions are used in a load of their own.
A page that passed is loaded again when its code, content or host changed. Its picture stands only when it draws exactly
  what passed: every box, style, text, image and font. Its actions are used once it passes without them at every width, or fails a second time (the home page: from its first check on), and again
  when its document, a fragment, a script, a block's style or the host changed. When only styles/ changed since a page passed they
  are owed: no pass, no round. The check that finds every page of the list built and nothing failing uses all owed ones. A page that failed ${ROUNDS} rounds is set aside until --again.
  --again, and the one check of a page fixed after it, wait until no other page is in work: failed with rounds left and changed since, or not judged yet.
  Not one whose check was stopped: the next check says so, holds nothing up for it, and does not count the round without a verdict, once per page.
  Not one with a service that refuses our address (dynamics-check.mjs --require-operated has said so): it cannot pass before the owner allows it.
  Only the home page gets its --again as soon as it was changed since it failed.
freeze, recheck without a slug, and a check of more than one page start as a job of run-bg.mjs. Started directly they print that command and do nothing,
  exit 64: no verdict (STARDUST_DIRECT=1 starts them directly).
Writes: ${GATES}/check/{log.jsonl,pages/<slug>.json,detail/<slug>-<w>.json,summary.json,summary.md} (prototype stage:
  check-prototype/) and gate-all's own tables. update-coverage.mjs --gate reads summary.json.`;

const readJson = (f, d = null) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, v) => { mkdirSync(dirname(f), { recursive: true }); const t = `${f}.${process.pid}.tmp`; writeFileSync(t, `${JSON.stringify(v, null, 1)}\n`); renameSync(t, f); };
const list = (s) => String(s).split(',').map((x) => x.trim()).filter(Boolean);
class Usage extends Error {}

export function parseArgs(argv, env = process.env) {
  const o = { cmd: 'check', slug: null, only: null, edsHost: null, stage: 'published', protoBase: null, widths: WIDTHS, threshold: 1, state: 'stardust/state.json', coverage: 'stardust/rollout/coverage/pages.json', pass: [], detail: true, detailMax: 12, browsers: Number(env.STARDUST_MAX_BROWSERS) || 3, width: null, hint: false, help: false };
  const rest = [...argv];
  if (['check', 'freeze', 'recheck', 'detail'].includes(rest[0])) o.cmd = rest.shift();
  if (['recheck', 'detail'].includes(o.cmd) && rest[0] && !rest[0].startsWith('--')) o.slug = rest.shift();
  while (rest.length) {
    const a = rest.shift();
    const v = () => { const x = rest.shift(); if (x === undefined || x.startsWith('--')) throw new Usage(`${a} needs a value`); return x; };
    if (a === '--help' || a === '-h') o.help = true;
    else if (a === '--only') o.only = list(v());
    else if (a === '--eds-host') o.edsHost = v();
    else if (a === '--stage') o.stage = v();
    else if (a === '--proto-base') o.protoBase = v();
    else if (a === '--widths') o.widths = list(v()).map(Number);
    else if (a === '--width') o.width = Number(v());
    else if (a === '--threshold') o.threshold = Number(v());
    else if (a === '--state') o.state = v();
    else if (a === '--coverage') o.coverage = v();
    else if (['--consent', '--dismiss', '--locale'].includes(a)) o.pass.push(a, v());
    else if (a === '--no-dismiss') o.pass.push(a);
    else if (a === '--detail-max') o.detailMax = Number(v());
    else if (a === '--no-detail') o.detail = false;
    else if (a === '--again') o.again = true;
    else if (a === '--max-browsers') o.browsers = Number(v());
    else if (a === '--deadline-hint') o.hint = true;
    else throw new Usage(`unknown argument ${a}`);
  }
  if (!['published', 'prototype'].includes(o.stage)) throw new Usage('--stage must be published or prototype');
  if (!o.widths.length || o.widths.some((w) => !(Number.isInteger(w) && w > 0))) throw new Usage('--widths needs whole numbers of px');
  if (!(Number.isFinite(o.threshold) && o.threshold >= 0)) throw new Usage('--threshold needs a percentage');
  if (!(Number.isInteger(o.browsers) && o.browsers > 0)) throw new Usage('--max-browsers needs a whole number');
  if (!(Number.isInteger(o.detailMax) && o.detailMax >= 0)) throw new Usage('--detail-max needs a whole number');
  if (o.cmd === 'recheck' && !o.help && (o.slug || o.width) && !(o.slug && Number.isInteger(o.width) && o.width > 0)) throw new Usage('recheck needs <slug> and --width together, or neither');
  if (o.cmd === 'detail' && !o.help && !(o.slug && Number.isInteger(o.width) && o.width > 0)) throw new Usage('detail needs <slug> and --width');
  return o;
}

// ---- pure: text ------------------------------------------------------------------------------------------
const INVISIBLE = /[\u200b\u2060\ufeff]/gu; // zero-width space, word joiner, no-break space of no width
const words = (s) => String(s || '').replace(INVISIBLE, '').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
/** What a side shows, prepared for lookups: spaced and squashed text, and its words. */
export function haystack(text) { const w = words(text); return { spaced: ` ${w.join(' ')} `, squashed: w.join(''), set: new Set(w) }; }
/** Is `text` shown? A short string must match whole words; a long one may be split by inline markup. */
export function shows(hay, text) {
  const w = words(text);
  if (!w.length) return true;
  if (hay.spaced.includes(` ${w.join(' ')} `)) return true;
  const sq = w.join('');
  if (sq.length < 8) return false;
  if (hay.squashed.includes(sq)) return true;
  // an element's own text with the inline child's left out ("from … a month"): its words are all there
  return w.length >= 4 && w.filter((x) => hay.set.has(x)).length / w.length >= 0.9;
}
/** The live snapshot's visible strings the build does not show. `variable` = the reference's self-varying rows. */
export function missingText(items, buildText, { variable = [], allow = [] } = {}) {
  const hay = haystack(buildText); const allowed = new Set(allow.map((x) => words(x).join(' ')));
  const seen = new Set(); const out = [];
  for (const it of items || []) {
    if (!['heading', 'text', 'link', 'button'].includes(it.kind) || it.state !== 'visible' || it.variable) continue;
    const key = words(it.text).join(' ');
    if (key.length < 2 || seen.has(key) || allowed.has(key)) continue;
    seen.add(key);
    if (variable.some((r) => it.y < r.y + r.h && it.y + it.h > r.y)) continue;
    if (!shows(hay, it.text) && !(it.said || []).some((x) => hay.squashed.includes(x))) out.push({ kind: it.kind, text: it.text, y: it.y });
  }
  return out;
}

const squash = (s) => words(s).join(''); const INLINE = /^(a|abbr|b|code|em|i|mark|q|small|span|strong|u)$/;
/**
 * The snapshot keeps an element's own text without what an inline child adds inside a word ("20<sup>th</sup> May" → "20 May"): each such
 * text is given back in full, from the snapshot's own copy of the page. A text with another inline child ("Take <a>one</a> brand") keeps its own words
 * and gets the full sentence as `said`: a page that shows that sentence shows the text. dom = ["tag", attributes, id, ...children].
 */
export function whole(items, dom) {
  const full = new Map(); const said = new Map(); const text = (n) => (typeof n === 'string' ? n : Array.isArray(n) ? n.slice(3).map(text).join('') : '');
  (function walk(n) {
    if (!Array.isArray(n)) return; const kids = n.slice(3);
    if (kids.some((k) => Array.isArray(k) && /^(sup|sub)$/.test(k[0]))) { const own = squash(kids.filter((k) => typeof k === 'string').join(' ')); if (own.length >= 2) full.set(own, text(n).replace(/\s+/g, ' ').trim()); }
    else if (kids.some((k) => typeof k === 'string' && squash(k)) && kids.some((k) => Array.isArray(k) && INLINE.test(k[0]))) { const own = squash(kids.filter((k) => typeof k === 'string').join(' ')); if (own.length >= 2) said.set(own, [...(said.get(own) || []), squash(text(n))]); }
    kids.forEach(walk);
  }(dom));
  // a long text is stored cut short: its beginning finds it
  const find = (k) => full.get(k) || (k.length >= 40 ? ([...full].find(([own]) => own.startsWith(k)) || [])[1] : undefined);
  return full.size || said.size ? items.map((i) => { const k = squash(i.text); const t = find(k); return t ? { ...i, text: t } : said.has(k) ? { ...i, said: said.get(k) } : i; }) : items;
}
/** One spelling for the addresses that mean the same page: own host dropped, no extension, no index, no trailing slash. */
export function linkKey(href, base, own = []) {
  let u; try { u = new URL(href, base); } catch { return String(href); }
  if (!/^https?:$/.test(u.protocol)) return u.href.toLowerCase();
  const host = own.includes(u.host) ? '' : u.host.replace(/^www\./, '');
  let path = u.pathname; try { path = decodeURIComponent(path); } catch { /* a bare %: as it is */ }
  return `${host}${path.toLowerCase().replace(/\.(html?|aspx?|php|jsp)$/, '').replace(/\/(index|default)?$/, '').replace(/[^\p{L}\p{N}/]+/gu, '-')}`;
}
/**
 * The platform serves no address that ends in a sign ("/news/open-day-2026."), or has an accent ("/café"): its page stands at the one without. A link of the live
 * page to such an address is the same as one of ours to that page, where our redirects have the old address (a sign at its end only: a row can lead elsewhere), or the
 * page is one of the run and has its document. Pure. redirects = the rows of the sheet, pages = [{ url, path }], path = where ours stands. → Map linkKey on the live
 * page → linkKey on ours
 */
export function signsDropped(redirects, pages, base) {
  const own = [new URL(base).host]; const out = new Map(); const add = (from, to, page) => { const [k, v] = [from, to].map((x) => linkKey(x || '', base, own)); if (k !== v && (page || k === `${v}-`)) out.set(k, v); };
  for (const r of redirects) add(r.Source || r.source, r.Destination || r.destination); for (const p of pages) add(p.url, p.path, true); return out;
}
/** Does it lead to a part of the page it stands on? Then it is the same link on both sides, whatever the page's address is on each. Pure. */
export function ownPart(href, base) { try { const u = new URL(href, base); const b = new URL(base); return u.hash.length > 1 && u.host === b.host && u.pathname === b.pathname && u.search === b.search; } catch { return false; } }
/** Are the words of `text` on the page, in order and close together (a link inside may add a few)? */
function inOrder(all, at, text) {
  const w = words(text); const span = w.length * 2 + 12;
  return (at.get(w[0]) || []).some((i) => { let k = 1; for (let j = i + 1; k < w.length && j < i + span && j < all.length; j += 1) if (all[j] === w[k]) k += 1; return k === w.length; });
}
/**
 * A drawing made of elements (role="img" with a name): the words in it are part of a picture, as they are for a screen reader. They are left out, and
 * its name is asked for instead, as the alt text of a picture is. A link in it stays; with a heading, a paragraph, a label, a table or a field in it (as for
 * the actions: `drawn` in actions-in-page.mjs), it is content that is
 * called a picture by mistake, and all of it stays. items = the snapshot's, dom = its copy of the page. Pure.
 */
export function pictured(items, dom) {
  const ids = new Map(); const of = new Map(); const text = (n) => (typeof n === 'string' ? n : Array.isArray(n) ? n.slice(3).map(text).join(' ') : '').replace(/\s+/g, ' ').trim();
  (function find(n) { if (Array.isArray(n)) { if ((n[1] || {}).id) ids.set(n[1].id, n); n.slice(3).forEach(find); } }(dom));
  const real = (n) => Array.isArray(n) && (/^(h[1-6]|p|label|table|blockquote|figcaption|button|input|select|textarea)$/.test(n[0]) || n.slice(3).some(real));
  (function walk(n, inside) {
    if (!Array.isArray(n)) return; const a = n[1] || {}; const name = a.role === 'img' && (text(a['aria-label'] || '') || text((a['aria-labelledby'] || '').split(/\s+/).map((x) => text(ids.get(x) || '')).join(' ')));
    const at = inside || (name && !real(n) ? { name } : null); if (at) of.set(n[2], at); n.slice(3).forEach((k) => walk(k, at));
  }(dom, null));
  const told = new Set(); return (items || []).flatMap((i) => { const at = ['text', 'heading'].includes(i.kind) ? of.get(i.n) : null; if (!at) return [i]; if (i.state !== 'visible' || told.has(at)) return []; told.add(at); return [{ ...i, kind: 'image', text: at.name }]; });
}
/**
 * What the pixels cannot show: words that were changed, links that go elsewhere, images without their alt text, text that is cut off.
 * live = { full (every text and link in full), items (what is visible, with its box), url }, page = { text, links [{ text, href }], alts,
 * hidden [texts clipped past half], cuts [clip-probe's findings], url }. live.cuts = the same of the live page. → [{ kind: 'words' | 'link' | 'alt' | 'cut', text, live?, build? }]. Pure.
 */
export function contentProblems(live, page, { variable = [], allow = [] } = {}) {
  const allowed = new Set(allow.map(squash)); const out = []; const seen = new Set();
  const add = (p) => { const k = `${p.kind} ${squash(p.text)} ${p.live || ''}`; if (!allowed.has(squash(p.text)) && !seen.has(k)) { seen.add(k); out.push(p); } };
  const visible = (live.items || []).filter((i) => i.state === 'visible' && !i.variable && !variable.some((r) => i.y < r.y + r.h && i.y + i.h > r.y));
  const heads = visible.map((i) => squash(i.text)).filter(Boolean); const shown = (k) => heads.some((v) => v === k || (v.length >= 40 && (k.startsWith(v.slice(0, 40)) || (k.length >= 8 && v.includes(k)))));
  const path = (h) => { try { return new URL(h, live.url).pathname; } catch { return h; } }; const seenLinks = new Set(visible.filter((i) => i.kind === 'link').map((i) => `${squash(i.text)} ${path(i.href)}`));
  const stream = squash(page.text); const all = words(page.text); const at = new Map(); all.forEach((x, i) => { if (!at.has(x)) at.set(x, []); at.get(x).push(i); });
  const own = [live.url, page.url].map((u) => { try { return new URL(u).host; } catch { return null; } }).filter(Boolean);
  const links = page.links.map((l) => ({ k: squash(l.text), to: linkKey(l.href, page.url, own), stays: ownPart(l.href, page.url) }));
  for (const i of live.full || []) {
    const k = squash(i.text); if (i.srOnly || k.length < 2 || !shown(k)) continue;
    if (k.length >= 8 && !stream.includes(k) && !(i.said || []).some((x) => stream.includes(x)) && !inOrder(all, at, i.text)) add({ kind: 'words', text: i.text });
    if (i.role === 'cta' && i.href && seenLinks.has(`${k} ${path(i.href)}`)) { // a closed menu's copy is judged when it is opened
      const same = links.filter((l) => l.k === k); const to = linkKey(i.href, live.url, own); const want = (live.moved && live.moved.get(to)) || to; const stays = ownPart(i.href, live.url);
      if (same.length && !same.some((l) => l.to === want || (stays && l.stays) || (l.to === to && live.moved && live.moved.files && live.moved.files.has(to)))) add({ kind: 'link', text: i.text, live: want || '/', build: same[0].to || '/' });
    }
  }
  // an invisible character inside a word splits it for a script and shows nothing: content bent to pass (alone it is an empty line)
  const inWord = /[\p{L}\p{N}][\u200b\u2060\ufeff]+(?=[\p{L}\p{N}])/gu; const odd = String(page.text || '').match(inWord);
  if (odd && ![...(live.full || []), ...(live.items || [])].some((i) => String(i.text).search(inWord) >= 0)) add({ kind: 'invisible', text: `${odd.length} invisible character(s)` });
  const alts = page.alts.map(squash);
  for (const i of visible) if (i.kind === 'image' && squash(i.text) && !alts.some((x) => x.includes(squash(i.text)))) add({ kind: 'alt', text: i.text });
  const cut = new Set((page.hidden || []).map(squash)); const open = new Set((page.shown || []).map(squash));
  for (const i of visible) { const k = squash(i.text); if (['text', 'heading', 'link', 'button'].includes(i.kind) && k.length >= 4 && cut.has(k) && !open.has(k)) add({ kind: 'cut', text: i.text }); }
  // and what is cut off by less than half: a text the live page shows, of which a visitor of the build cannot get to a part
  const onLive = [...new Set([...visible.map((i) => squash(i.text)), ...(live.full || []).filter((i) => !i.srOnly && shown(squash(i.text))).map((i) => squash(i.text))])]; const told = out.filter((p) => p.kind === 'cut').map((p) => squash(p.text));
  const there = new Map(); for (const f of live.cuts || []) { const k = squash(f.text); const l = lostText(f); const o = there.get(k) || { x: 0, y: 0 }; there.set(k, { x: Math.max(o.x, l.x), y: Math.max(o.y, l.y) }); }
  for (const f of live.cuts === null ? [] : page.cuts || []) {
    const k = squash(f.text); const l = lostText(f); const o = there.get(k) || { x: 0, y: 0 }; if (k.length < 2 || (l.all && open.has(k)) || told.some((t) => t.includes(k)) || !onLive.some((t) => t.includes(k))) continue;
    const px = [l.x > CUT_X && l.x > o.x + CUT_X ? `${l.x} px at the side` : '', l.y > CUT_Y * (f.lineH || 0) && l.y > o.y + CUT_X ? `${f.hiddenLines ? `${f.hiddenLines} of ${f.lines} line(s)` : `${l.y} px in height`}` : ''].filter(Boolean).join(', ');
    if (px) add({ kind: 'cut', text: f.text, px });
  }
  return out;
}
export const CUT_X = 3; // px of a line that may be past an edge: a letter ends before its box does
export const CUT_Y = 0.2; // the same in height, as a share of the line: above and below the letters it is empty
/** How much of a text nobody can get to, of one of clip-probe's findings: { x, y } px, all = nothing of it shows. A snapshot from before `lost` was measured says it by its clipper; none = past the page's edge, where the page scrolls to. Pure. */
export function lostText(f) {
  if (!/^TEXT/.test(f.kind) || /COLLAPSED$/.test(f.kind)) return { x: 0, y: 0 }; // a "read more" opens it; a control's label is a text of its own
  const all = f.hiddenLines != null && f.hiddenLines === f.lines;
  if (f.lost) return { ...f.lost, all };
  if (!f.clipper || /SCROLL/.test(f.kind)) return { x: 0, y: 0 };
  return /X-/.test(f.kind) ? { x: f.cut || Infinity, y: 0 } : { x: 0, y: f.cut || Infinity, all };
}
/** What an embed shows: its host, path and the long values of its query (a film's or a form's id); how it is shown (rel=0, vq=…) and who shared it (si, utm_…) is left out.
 *  So is what changing() found, and the address of the page itself (`own` = its hosts), written plainly or in base64. */
export function embedKey(src, { changes = new Set(), own = [] } = {}) {
  let u; try { u = new URL(src); } catch { return String(src); }
  const host = (v) => { try { return new URL(v).host; } catch { return null; } }; const ours = (v) => [v, Buffer.from(v.replace(/\./g, '='), 'base64').toString()].some((x) => own.includes(host(x)));
  return `${u.host.replace(/^www\./, '').replace('youtube-nocookie.', 'youtube.')}${u.pathname.replace(/\/$/, '')} ${[...u.searchParams].filter(([k, v]) => v.length >= 8 && !/^(si|feature|origin|referrer|utm_.*)$/i.test(k) && !changes.has(`${u.host}${u.pathname} ${k}`) && !ours(v)).map(([k, v]) => `${k}=${v}`).sort().join('&')}`.trim();
}
/** Embeds only one side has. Their insides are not in the pictures (stitch-shot coverEmbeds), so the address is what is compared. */
export function embedProblems(live = [], build = [], how = {}) {
  const { gone, more } = embedsApart(live, build, how);
  return [...gone.filter((e) => !e.aside).map((e) => ({ kind: 'embed', text: `${embedKey(e.src, how)} is missing` })), ...more.filter((e) => !e.aside).map((e) => ({ kind: 'embed', text: `${embedKey(e.src, how)} is not on the live page` }))];
}
function embedsApart(live, build, how) {
  const more = [...build]; const gone = live.filter((e) => { const i = more.findIndex((x) => embedKey(x.src, how) === embedKey(e.src, how)); if (i >= 0) more.splice(i, 1); return i < 0; }); return { gone, more };
}
/** A badge at the edge of the window that only the live page has (a spam check bound to its address): it fails nothing, the owner has to supply it. */
export const embedNotes = (live = [], build = [], how = {}) => embedsApart(live, build, how).gone.filter((e) => e.aside).map((e) => `not rebuilt: ${embedKey(e.src, how).split(' ')[0]}, a badge at the edge of the window: the owner has to supply it for the new address`);
/** What another load of the same page writes differently into an embed's address: a value that was never the same in at least three loads. loads = the `embeds` of each. → Set of "host/path name" */
export function changing(loads) {
  const seen = new Map();
  loads.forEach((embeds, n) => (embeds || []).forEach((e) => { let u; try { u = new URL(e.src); } catch { return; } u.searchParams.forEach((v, k) => { const id = `${u.host}${u.pathname} ${k}`; if (!seen.has(id)) seen.set(id, []); seen.get(id).push({ n, v }); }); }));
  return new Set([...seen].filter(([, l]) => new Set(l.map((x) => x.n)).size >= 3 && new Set(l.map((x) => x.v)).size === l.length).map(([id]) => id));
}
const filmName = (f) => { try { return new URL(f.src).pathname.split('/').pop() || f.src; } catch { return String(f.src); } };
/** Nothing is known of it but its address and how long an answer was: it did not load. */
const unloaded = (f) => !f.seconds && !f.size;
/** Is it the same film? The same address, else the same file (length in bytes), else the same running time and shape. → true, false, or null = nothing to tell it by. */
export function sameFilm(a, b) {
  if (embedKey(a.src) === embedKey(b.src)) return true;
  if (a.bytes && b.bytes && a.bytes === b.bytes) return true;
  if (a.seconds && b.seconds && a.size && b.size) return Math.round(Math.abs(a.seconds - b.seconds) * 100) <= 10 && Math.abs(a.size[0] / a.size[1] - b.size[0] / b.size[1]) <= 0.01;
  return a.bytes && b.bytes && unloaded(a) === unloaded(b) ? false : null; // the length of what did not load says nothing against a film
}
/** The live page's film did not load when its picture was taken, twice, and ours did: nothing says whether it is the same. No fault of ours. */
const unlike = (live, ours) => unloaded(live) && !unloaded(ours) && sameFilm(live, ours) === null;
export function filmNotes(live = [], build = []) {
  const have = [...build]; const rest = (live || []).filter((f) => { const i = have.findIndex((x) => sameFilm(f, x)); if (i >= 0) have.splice(i, 1); return i < 0; });
  return rest.flatMap((f) => { const x = have.shift(); return x && unlike(f, x) ? [`film not compared: ${filmName(f)} did not load on the live page when its picture was taken, asked for twice; ours plays ${filmName(x)}${x.seconds ? ` (${x.seconds} s)` : ''}. Nothing to repair here: look once whether it is the same film`] : []; });
}
/**
 * The films that play by themselves, live and build. Their moment is not in the pictures (stitch-shot coverFilms), so the film, its place and
 * its size are what is compared: the visible area, and where the whole picture lies in it. `height` = the live page's. `live` is undefined for a
 * reference that was frozen before films were covered: it shows a moment of the film, and cannot be compared. Pure.
 */
export function filmProblems(live, build = [], height = Infinity) {
  const bad = (text) => ({ kind: 'film', text }); const px = (l) => `${l[2]}×${l[3]} at ${l[0]}, ${l[1]}`;
  if (!live) return build.length ? [bad(`the live picture is from before films were compared: delete its baseline.json and start ${FREEZE_JOB}`)] : [];
  const have = [...build]; const pairs = []; const rest = [];
  for (const f of live) { const i = have.findIndex((x) => sameFilm(f, x)); if (i >= 0) pairs.push([f, have.splice(i, 1)[0]]); else rest.push(f); }
  const out = []; const about = (f) => `${filmName(f)}${f.seconds ? ` (${f.seconds} s)` : ''}`;
  for (const f of rest) { const x = have.shift(); if (!(x && unlike(f, x))) out.push(bad(!x ? `${filmName(f)} does not play here: put its file into the site's own media, not into the service's player` : sameFilm(f, x) === null ? `${filmName(x)} did not load, so nothing says that it is the live page's ${filmName(f)}: use the same file` : `${about(x)} is not the live page's ${about(f)}`)); if (x) pairs.push([f, x]); }
  out.push(...have.map((f) => bad(`${filmName(f)} does not play on the live page`)));
  for (const [a, b] of pairs) {
    const off = (p, q, tall) => { const near = (i, room) => Math.abs(p[i] - q[i]) <= room; const w = Math.max(OVERFLOW_TOL, p[2] * HEIGHT_TOL); return !(near(0, w) && near(2, w) && near(3, Math.max(OVERFLOW_TOL, p[3] * HEIGHT_TOL)) && near(1, tall)); };
    if (off(a.area, b.area, Math.max(OVERFLOW_TOL, height * HEIGHT_TOL))) { out.push(bad(`${filmName(b)} has another place or size: ${px(b.area)}, on the live page ${px(a.area)}`)); continue; }
    const inside = (f) => [f.frame[0], f.frame[1] - f.area[1], f.frame[2], f.frame[3]]; if (a.frame && b.frame && off(inside(a), inside(b), Math.max(OVERFLOW_TOL, a.frame[3] * HEIGHT_TOL))) out.push(bad(`${filmName(b)} is cut or stretched differently: its whole picture is ${px(inside(b))}, on the live page ${px(inside(a))}`));
  }
  return out;
}
/** Ours has entrances, and the live picture was taken by a capture that left them at their first frame: it can show a gap, and cannot be compared. Pure. */
export const entranceProblems = (live, build) => (build.entrances > 0 && live.entrances === undefined ? [{ kind: 'capture', text: `the live picture is from before entrances were shown at their end, it can have gaps: delete its baseline.json and start ${FREEZE_JOB}` }] : []);
/**
 * Text drawn with other edges than on the live page (-webkit-font-smoothing): what macOS shows and no picture made on Linux. live, build = { value:
 * characters }, from smoothingInPage; one side without it (a reference from before) is not compared. → [problem]. Pure.
 */
export function smoothingProblems(live, build) {
  const share = (s, v) => { const all = Object.values(s || {}).reduce((x, n) => x + n, 0); return all && !s.unknown ? (s[v] || 0) / all : null; }; const pc = (x) => `${Math.round(x * 100)} %`;
  return ['antialiased', 'none'].flatMap((v) => { const [a, b] = [share(live, v), share(build, v)]; return a === null || b === null || Math.abs(a - b) <= 0.1 ? [] : [{ kind: 'smoothing', text: `-webkit-font-smoothing: ${v} is on ${pc(a)} of the live page's text and on ${pc(b)} of ours: set it as there, only a Mac draws the difference` }]; });
}
const say = { moves: (p) => p.text, field: (p) => p.text, photo: (p) => p.text, smoothing: (p) => p.text, capture: (p) => p.text, film: (p) => `film: ${p.text}`, invisible: (p) => `${p.text} inside words that the live page does not have: remove them`, embed: (p) => `embed: ${p.text.slice(0, 160)}`, words: (p) => `words changed: "${p.text.slice(0, 60)}"`, link: (p) => `link "${p.text.slice(0, 40)}"${p.bare ? ' (it has no words of its own: this is its name or the heading of its card)' : ''} goes to ${p.build}, on the live page to ${p.live}`, alt: (p) => `alt text missing: "${p.text.slice(0, 60)}"`, cut: (p) => `text cut off: "${p.text.slice(0, 60)}"${p.px ? ` (${p.px}: let it wrap, or scroll in a box of its own)` : ''}` };

/** The media rules of a stylesheet that apply only at, or a few px around, one gate width: [{ line, rule, width }]. */
export function fittedRules(css, widths = WIDTHS) {
  const out = []; const px = (q, re) => [...q.matchAll(re)].map((m) => Number(m[1]));
  for (const m of String(css).matchAll(/@media[^{]*/g)) for (const q of m[0].split(',')) {
    const exact = px(q, /\(\s*width\s*[:=]\s*([\d.]+)px/g); const min = [...exact, ...px(q, /min-width:\s*([\d.]+)px/g), ...px(q, /width\s*>=?\s*([\d.]+)px/g), ...px(q, /([\d.]+)px\s*<=?\s*width/g)]; const max = [...exact, ...px(q, /max-width:\s*([\d.]+)px/g), ...px(q, /width\s*<=?\s*([\d.]+)px/g), ...px(q, /([\d.]+)px\s*>=?\s*width/g)];
    if (!min.length || !max.length) continue; const lo = Math.max(...min); const hi = Math.min(...max); const w = widths.find((x) => x >= lo && x <= hi);
    if (w && hi - lo <= FITTED_MAX) out.push({ line: css.slice(0, m.index).split('\n').length, rule: q.trim().replace(/\s+/g, ' '), width: w });
  }
  return out;
}
/** The same for every stylesheet of the project. */
const fittedFiles = () => ['blocks', 'styles'].filter(existsSync).flatMap((d) => readdirSync(d, { recursive: true }).filter((f) => f.endsWith('.css')).flatMap((f) => fittedRules(readFileSync(join(d, f), 'utf8')).map((x) => `${join(d, f)}:${x.line} ${x.rule}`)));

// ---- pure: rows ------------------------------------------------------------------------------------------
const actionReasons = (a) => { if (a.error) return [a.error]; const l = a.problems.filter((p) => !p.time); return [...l.slice(0, 6).map(sayAction), ...(l.length > 6 ? [`and ${l.length - 6} more actions`] : [])]; };
/** What ours had no time for, twice: no fault of the page, and no pass. */
export const TIME_UP = 'not judged, no fault of the page and no round used: there was no time left for';
/** Nor where a panel that ours opened and could not close lay over it. */
const LIES_UNDER = 'not judged, no round used: a panel of the page stayed open over';
/** Nor where a control changed the address and the page by a script: what came after it is not recorded. */
const WAS_LEFT = 'not judged, no round used: a control left the page while it was used:';
/** Nor what changes on the live page only where something also moves by itself: nobody can tell what the press did. */
const BY_ITSELF = 'not judged, no round used: on the live page only what also moves there by itself changed. Use each there and on ours, and say what you saw:';
/** Nor what the live page itself had no time for, in all its loads: what ours does was compared with nothing. */
const NOT_THERE = 'not judged, no round used: nobody saw what the live page does there. It is no fault of ours and no pass:';
/** The width with that: alone it is owed, beside a failure it is said. `timeUp` = in how many checks in a row (timesUp). Pure. */
function withTime(r) { const l = ((r.actions || {}).problems || []).filter((p) => p.time); if (!l.length) return r; const say = (head, x) => (x.length ? [`${head} ${x.slice(0, 3).map(sayAction).join('; ')}${x.length > 3 ? ` … (${x.length})` : ''}`] : []); const line = [...say(TIME_UP, l.filter((p) => !p.under && !p.left && !p.plays && !p.there)), ...say(LIES_UNDER, l.filter((p) => p.under)), ...say(WAS_LEFT, l.filter((p) => p.left)), ...say(BY_ITSELF, l.filter((p) => p.plays)), ...say(NOT_THERE, l.filter((p) => p.there))].join('; '); return r.reasons.length ? { ...r, reasons: [...r.reasons, line] } : { ...owe(r, line), timeUp: l.some((p) => p.what === ONCE_MORE) ? 0 : 1 }; }
/** After two checks in which nothing of the page changed another one does not help: the check cannot see it (close-run.mjs). Pure. */
export const timesUp = (old, now, same) => (now.timeUp && same && old && old.timeUp ? { ...now, timeUp: old.timeUp + 1 } : now);
/**
 * Did the machine lose the picture of our page, and not the page itself? `said` = what the capture said (eds.json). A capture that was ended because it took
 * too long, or a browser that died: it is taken once more, alone. An answer of the host (404, 500) is the page's own. → why, or null. Pure.
 */
export function lostPicture(said) {
  const text = said || ''; if (/TIMEOUT$|Timeout \d+ ?ms exceeded/i.test(text)) return 'its picture was not done in time'; // asked first: a capture ended for its time says `exit null: … TIMEOUT`
  return /has been closed|Target closed|Target crashed|Page crashed|Failed to launch|ENOMEM|EAGAIN|ENOSPC|exit (?:null|SIG\w+|137|139)\b/i.test(text) ? 'its browser died' : null;
}
/** The actions of our page were not used, and that says nothing about them: it stopped answering, or its browser died, twice. → why, or null. Pure. */
export const lostUse = (error) => (/^the page stopped answering/.test(error || '') ? 'its actions were not done, the page stopped answering' : lostPicture(error) === 'its browser died' ? 'its actions were not done, its browser died' : null);
const actionsLost = (r) => { const why = r.actions && r.actions.lost; if (!why || r.reasons.length > 1) return {}; return { lost: why, error: `not judged: ${why}, twice. No round is used this time; if nothing of the page changes and the next check says it again, it counts` }; };
/**
 * A lost picture uses no round, once. So do actions that could not be used (lostUse). Lost in the next check too, with nothing of the page changed (`same`), it is the page's own: a failure that uses a
 * round, or a script that never ends would be checked for ever. After a change the count starts again. Pure.
 */
export function lostAgain(old, now, same) {
  if (!now.lost) return now; const lostChecks = same && old ? (old.lostChecks || 0) + 1 : 1; if (lostChecks < 2) return { ...now, lostChecks };
  const { error, lost, ...r } = now; return { ...r, lostChecks, reasons: [`${lost} in ${lostChecks} checks in a row, twice in each, and nothing of the page has changed since: look for a script of the page that never ends`] };
}
/** One width of one page: gate-all's row + the page read → { pass, pct, heightDelta, overflow, missing, reasons, error? }. */
export function widthResult(row, read) {
  const pct = row ? (row.alignedPct ?? row.pct ?? null) : null;
  const r = { pass: false, pct, heightDelta: row ? row.heightDelta ?? null : null, overflow: read ? read.overflow ?? null : null, missing: read && read.missing ? read.missing : [], content: read && read.content ? read.content : [], reasons: [] };
  if (read && read.look) r.look = read.look; if (read && read.notes && read.notes.length) r.notes = read.notes; if (read && read.pictures) r.pictures = read.pictures; if (read && read.data) r.data = read.data; if (read && read.mark) r.mark = read.mark; if (read && read.first) r.first = read.first; if (read && read.jumps) r.jumps = read.jumps; if (read && read.designs) r.designs = read.designs; if (read && read.day) r.day = read.day; if (read && read.later) r.later = read.later; if (read && read.lapsed) r.lapsed = read.lapsed; if (read && read.late) r.late = read.late; if (read && read.unsure) r.unsure = read.unsure; if (read && read.follows) r.follows = read.follows; if (read && read.cards && read.cards.length) r.cards = read.cards; if (read && read.above) r.above = read.above; if (read && read.refusedBy) r.refusedBy = read.refusedBy; if (read && read.heads && read.heads.length) r.heads = read.heads; if (read && read.spaces && read.spaces.length) r.spaces = read.spaces; if (read && read.bare) r.bare = read.bare; if (read && read.steps && read.steps.length) r.steps = read.steps; if (read && read.unseen && read.unseen.length) { r.unseen = read.unseen; r.unseenAt = read.unseenAt; } // pictures that had not come when the page was read
  if (!row) return { ...r, error: 'no gate row', reasons: ['no gate row'] };
  if (row.error && row.pct == null) return { ...r, error: row.error, reasons: [row.error], ...(row.lost ? { lost: row.lost } : {}), ...(row.away ? { away: true } : {}) };
  const pixelOk = row.pass; // gate-all's overrides.json is not read here
  r.pixelPass = !!pixelOk;
  if (read && read.reference) r.reasons.push(read.reference);
  if (read && read.handMask) r.reasons.push('masks.json hides part of the page: remove its entry (recheck masks what the live page varies)');
  if (!pixelOk) r.reasons.push(...(row.reasons && row.reasons.length ? row.reasons : ['pixel or height over the bar']));
  if (!pixelOk && read && read.drift) r.reasons = r.reasons.map((l) => (/^pixel /.test(l) ? `${l} (${read.drift})` : l)); // on the line it explains: a line of its own would count as a cause
  if (!read || read.error) return { ...r, error: read ? read.error : 'page not read', reasons: [...r.reasons, `page read: ${read ? read.error : 'not done'}`] };
  if (read.still) r.reasons.push(read.still); r.reasons.push(...(read.stands || []), ...(read.designs || []), ...(read.dead || []), ...(read.unreached || []), ...(read.lapsed || [])); if (read.files) r.reasons.push(read.files);
  if (r.overflow > OVERFLOW_TOL) r.reasons.push(`overflow +${r.overflow}px${read.wide && read.wide.length ? ` (${read.wide.join(', ')})` : ''}`);
  if (r.missing.length) r.reasons.push(`missing text ${r.missing.length}: ${r.missing.slice(0, 3).map((m) => `"${m.text.slice(0, 40)}"${m.held ? ' (it is in our page, but a visitor does not see it at this width)' : ''}`).join(', ')}`);
  if (read.actions) { r.actions = read.actions; r.reasons.push(...actionReasons(r.actions)); if (r.actions.error) return { ...r, error: r.actions.error, ...actionsLost(r) }; }
  r.reasons.push(...r.content.slice(0, 6).map((p) => say[p.kind](p))); if (r.content.length > 6) r.reasons.push(`and ${r.content.length - 6} more content differences`);
  r.pass = r.reasons.length === 0;
  return withTime(r);
}
/**
 * A page that fails again, before the second look at its live page: what of it no look can change, and what is looked at again. Final are: all reasons of a width
 * that waits for no look; what only our page can cause (too wide, a hand-made mask, the smoothing of type), and what waits for an answer (not-seen.mjs); and a missing text, a changed word, a link or an alt
 * text that is the same at three widths or more, for each width is a load of its own of the live page. Not one with a number in it, one the live page is
 * known to change (`changing`: texts), nor at a width where some texts came late (`late`). In doubt: looked at again. Pure. → { now, again: [{ what, widths }] }
 */
export function finalNow(widths, waits, { changing = [], late = [] } = {}) {
  const fails = Object.entries(widths).filter(([, r]) => !r.pass && !r.owed && r.pct != null).map(([w, r]) => [Number(w), r]); const waiting = new Set(waits.map(Number)); const by = { now: new Map(), again: new Map() }; const put = (k, what, w) => by[k].set(what, [...(by[k].get(what) || []), w]);
  const partsOf = (r) => [...(r.missing || []).map((m) => ({ text: m.text, what: `missing text "${m.text.slice(0, 40)}"` })), ...(r.content || []).filter((c) => /^(words|link|alt)$/.test(c.kind)).map((c) => ({ text: c.text, what: say[c.kind](c) }))];
  const count = new Map(); for (const [w, r] of fails) if (!late.map(Number).includes(w)) for (const what of new Set(partsOf(r).map((x) => x.what))) count.set(what, (count.get(what) || 0) + 1);
  for (const [w, r] of fails) {
    const sure = !waiting.has(w);
    const parts = partsOf(r); const ours = /^(overflow \+|masks\.json |\d+ links? to a file on the old site)/; const never = (r.content || []).filter((c) => c.kind === 'smoothing' || c.noLook).map((c) => say[c.kind](c));
    for (const x of parts) put(sure || (count.get(x.what) >= 3 && !late.map(Number).includes(w) && !/\d/.test(x.text) && !changing.some((t) => t.includes(x.text) || x.text.includes(t))) ? 'now' : 'again', x.what, w);
    for (const x of r.reasons) if (!/^missing text \d|^and \d+ more content/.test(x) && !parts.some((y) => y.what === x)) put(sure || ours.test(x) || never.includes(x) ? 'now' : 'again', x, w);
  }
  return Object.fromEntries(Object.entries(by).map(([k, m]) => [k, [...m].map(([what, ws]) => ({ what, widths: ws }))]));
}
/** That, as one line. It says NOW only where there is something to repair. */
export function finalLine(slug, { now, again }) {
  const l = (x) => `${x.slice(0, 6).map((r) => `${r.widths.join(', ')}: ${r.what.slice(0, 160)}`).join('; ')}${x.length > 6 ? `; and ${x.length - 6} more` : ''}`;
  return `${now.length ? `NOW: ${slug} fails again. Repair now, no look changes it: ${l(now)}. ` : `${slug} fails again. `}The live page is looked at again for: ${l(again) || 'nothing else'}. Not judged yet, no round is used`;
}
export const OWED = 'pictures pass, actions owed';
const OWED_LOADS = 6; // of our own page, for controls that were not pressed since another one had left it: what is still open then is said as not judged
/** A width whose picture, text and links pass and whose actions were not used with the code of now: no pass, and no failed round. Pure. */
export const owe = (r, why = OWED) => ({ ...r, pass: false, owed: true, reasons: [why] });
/** Where the live page's own were never recorded: there is nothing to compare with, the pictures are judged all the same. */
export const UNRECORDED = `${OWED}: the live page's are not recorded by these scripts`;
/** The same width once they were used. Pure. */
export function withActions({ owed, timeUp, ...r }, actions) { const reasons = actionReasons(actions); const now = { ...r, actions, pass: !reasons.length, reasons, ...(actions.error ? { error: actions.error } : {}) }; return withTime({ ...now, ...actionsLost(now) }); }
export const UNJUDGED = 'not judged yet: its check is running or was stopped, run check again';
/** A page's row in the shape update-coverage.mjs --gate reads: the worst width decides, an error never passes. */
export function pageRow(page) {
  if (page.pending) page = { ...page, widths: Object.fromEntries(Object.entries(Object.keys(page.widths || {}).length ? page.widths : { [page.pending]: {} }).map(([w, r]) => [w, { ...r, pass: false, pct: null, error: page.why || UNJUDGED, reasons: [page.why || UNJUDGED] }])) };
  const ws = Object.entries(page.widths || {}).map(([w, r]) => ({ w: Number(w), ...r }));
  const bad = ws.filter((r) => !r.pass); const measured = bad.filter((r) => !r.error || r.pct != null);
  // the same reason at several widths is one line: "360, 768: missing text 1: …"
  const owed = bad.length > 0 && bad.every((r) => r.owed); // beside a failure it says nothing new
  const why = new Map(); for (const r of owed ? bad : bad.filter((x) => !x.owed)) for (const x of r.reasons) why.set(x, [...(why.get(x) || []), r.w]);
  const max = (k) => ws.reduce((m, r) => (r[k] != null && (m == null || Math.abs(r[k]) > Math.abs(m)) ? r[k] : m), null);
  return { slug: page.slug, path: page.path, template: page.template ?? null, liveUrl: page.build, url: page.url,
    pass: ws.length > 0 && bad.length === 0, ...(owed ? { owed } : {}), pct: bad.length && !measured.length ? null : max('pct'), heightDelta: max('heightDelta'),
    reasons: [...why].map(([x, w]) => `${w.join(', ')}: ${x}`), failing: owed ? ['actions-owed'] : measured.length ? ['quick-check'] : bad.length ? ['capture'] : [],
    ...(bad.length && !measured.length ? { error: `pixel error: ${bad[0].error}` } : {}), ...(bad.length && bad.every((r) => r.lost || r.owed) && !owed ? { lost: true } : {}),
    unchecked: WIDTHS.filter((w) => !(page.widths || {})[w]), widths: page.widths, at: page.at, ...(page.final ? { final: true } : {}) };
}
const OPEN = [/NOT CHECKED/, /NOT TRIED/, /BY NAME ONLY/, /^DRAWN DIFFERENTLY/];
/** What a person has to look at, for the output, which shows the first ones only: what can hide a dead button comes first. → lines */
export function openNotes(pages) {
  const all = pages.flatMap((r) => Object.entries(r.widths || {}).flatMap(([w, x]) => tellNotes((x.actions || {}).notes || []).map((n) => ({ rank: OPEN.findIndex((k) => k.test(n)), line: `${r.slug} — ${w}: ${n}` })))); return all.filter((x) => x.rank >= 0).sort((a, b) => a.rank - b.rank).map((x) => x.line);
}
/** heightLine of the pages that are changed anyway: those that fail at another width, and those that share a block with one that fails. blocksOf(slug) → names. → lines. Pure. */
export function heightsAnyway(rows, blocksOf) {
  const bad = rows.filter((r) => !r.pass && !r.owed && !r.lost); const touched = new Set(bad.flatMap((r) => blocksOf(r.slug)));
  return rows.filter((r) => bad.includes(r) || (r.pass && blocksOf(r.slug).some((b) => touched.has(b)))).map((r) => heightLine(r.slug, r.widths)).filter(Boolean);
}
/** What is ours to repair and fails nothing: photos that came smaller than the live page's, one line each; data for search engines, and a menu that says where the visitor is, that the live page has and ours has not. → lines */
export const openRepairs = (rows) => [...[...dataRepairs(rows).map((d) => d.line), ...markRepairs(rows), ...firstRepairs(rows), ...jumpRepairs(rows), ...headRepairs(rows), ...wideRepairs(rows)].map((l) => `REPAIR ${l}`), ...rows.flatMap((r) => [...pictureRepairs(r.widths), ...turnRepairs(r.widths), ...followRepairs(r.widths), ...cardRepairs(r.widths), ...overRepairs(r.widths), ...dayRepairs(r.widths), ...laterRepairs(r.widths)].map((l) => `REPAIR ${r.slug} — ${l}`))];
/**
 * A page's verdict of this check for the log: summary.json holds the last check only, and the page's record is written over. What it was before, whether anything of the page changed since, the
 * percentage at each width and why. null = as before, and nothing changed: nothing to keep. Pure.
 */
export function verdict(prev, page) {
  const short = (p) => (!p || !Object.keys(p.widths || {}).length ? null : ((r) => ({ is: r.pass ? 'pass' : r.owed ? 'owed' : r.lost ? 'lost' : 'fail', reasons: r.reasons }))(pageRow({ ...p, pending: undefined }))); const [was, now] = [short(prev), short(page)]; if (!now) return null;
  const changed = !(prev && prev.inputs && prev.inputs === page.inputs); if (was && !changed && was.is === now.is && String(was.reasons) === String(now.reasons)) return null; const l = now.reasons;
  return { slug: page.slug, is: now.is, was: was && was.is, changed, round: roundsOf(page), pct: Object.fromEntries(Object.entries(page.widths).map(([w, r]) => [w, r.pct ?? null])), ...(l.length ? { why: l.slice(0, 12).map((x) => x.slice(0, 200)), ...(l.length > 12 ? { more: l.length - 12 } : {}) } : {}) };
}
/**
 * Which reasons of a page two repairs have not moved: the same words in its last three verdicts, each of its numbers within a tenth, and the page changed before the second and before the third.
 * verdicts = those of one page in their order (verdict, from log.jsonl). → [reason of now]. Pure.
 */
export function unmoved(verdicts) {
  const [a, b, c] = verdicts.slice(-3); if (!c || !b.changed || !c.changed) return []; const NUMBER = /\d+(?:\.\d+)?/g; const plain = (t) => t.replace(NUMBER, '#'); const near = (x, y) => Math.abs(x - y) <= Math.max(0.05, Math.abs(y) * 0.1);
  const has = (v, t) => (v.why || []).some((x) => plain(x) === plain(t) && [...x.matchAll(NUMBER)].every((n, i) => near(Number(n[0]), Number(t.match(NUMBER)[i])))); return (c.why || []).filter((t) => has(a, t) && has(b, t));
}
/** For the failed pages, one line each: whose fault it is comes first, then the next repair. It ends nothing and passes nothing. rows = [{ slug }], lines = log.jsonl. Pure. */
export function unmovedLines(rows, lines) {
  const by = new Map(); for (const t of lines) if (t.includes('"step":"verdict"')) { try { const v = JSON.parse(t); by.set(v.slug, [...(by.get(v.slug) || []), v]); } catch { /* a torn line */ } }
  return rows.flatMap(({ slug }) => { const l = unmoved(by.get(slug) || []); return l.length ? [`${slug}: two repairs have not moved ${l.length > 1 ? `these ${l.length}` : 'this'}: ${l.slice(0, 3).map((t) => `"${t.slice(0, 140)}"`).join(', ')}${l.length > 3 ? ` and ${l.length - 3} more` : ''}. Before the next repair find out whose fault it is: look at the place on the live page and on ours by hand, once. The page stays failed`] : []; });
}
/**
 * For the failed pages, one line for each company whose service did not serve our address while the page was looked at: what is missing can be its part. It excuses nothing. Not the live site itself: what our page asks there is brought over. pages = the records. Pure.
 */
export function refusedLines(pages) {
  return pages.flatMap((p) => { const by = new Map(Object.values(p.widths || {}).filter((r) => !r.pass).flatMap((r) => r.refusedBy || []).filter((x) => !p.url || x.host.replace(/^www\./, '') !== new URL(p.url).host.replace(/^www\./, '')).map((x) => [x.host, x.why])); return [...by].map(([host, why]) => `${p.slug}: ${host} does not serve this address, it ${why}. The page stays failed, and what this service draws can be missing for that reason alone. First see that it is asked as the live page asks it (the same key, the same id). It is? Then enter it once for the owner (\`outside\` of its feature in parity.json), and neither rebuild that part nor check again for it alone; everything else on the page is repaired and goes through the full check, after the pages that can pass (the home page keeps its place within its first hour)`); });
}
/** The page × width whose places are told (an overflow or missing text already names itself): pixel failures worst first, every template once before any twice. */
export function pickDetails(rows, max) {
  const all = rows.flatMap((r) => Object.entries(r.widths).filter(([, x]) => x.pixelPass === false && !x.error).map(([w, x]) => ({ slug: r.slug, template: r.template || r.slug, width: Number(w), url: r.url, build: r.liveUrl, weight: x.pct || 0 })))
    .sort((a, b) => b.weight - a.weight || a.slug.localeCompare(b.slug) || a.width - b.width);
  const seen = new Set(); const first = []; const later = [];
  for (const d of all) { if (seen.has(d.template)) later.push(d); else { seen.add(d.template); first.push(d); } }
  return [...first, ...later].slice(0, max);
}
const detailFile = (o, d) => join(outDir(o), 'detail', `${d.slug}-${d.width}.json`);
/** Where a failing picture differs, from the comparison that failed it: the offset steps, and the bands with the most different pixels. */
function whereItDiffers(o, { slug, width, build }) {
  const px = readJson(join(tableDir(o, width), slug, 'pixel.json')) || {}; const al = px.aligned || {};
  const bands = ((al.used ? al.bands : px.bands) || []).map((b) => ({ y: b.y0, pct: Number(b.pct.toFixed(1)) })).filter((b) => b.pct > 0).sort((a, b) => b.pct - a.pct).slice(0, 6);
  return { slug, width, build, steps: (al.steps || []).slice(0, 12), bands };
}
const sayPlaces = (o, v) => `  places ${v.slug}-${v.width}: ${v.steps.length} offset step(s)${v.steps.length ? ` from y ${v.steps.slice(0, 3).map((s) => `${s.y} (${s.shift > 0 ? '+' : ''}${s.shift}px)`).join(', ')}` : ''}; worst bands ${v.bands.slice(0, 3).map((b) => `y ${b.y} ${b.pct}%`).join(', ') || 'none'} → ${detailFile(o, v)}`;
/** One page × width, on demand: its places, and what its load shows part by part, live and ours (content-presence). Judges nothing. */
async function detail(o) {
  const x = readJson(join(outDir(o), 'pages', `${o.slug}.json`)); if (!x || !x.build || !(x.widths || {})[o.width]) throw new Usage(`no check has judged ${o.slug} at ${o.width} px yet`);
  const { diffDir } = await siblings(); const live = liveSide(o, o.slug, o.width); const v = whereItDiffers(o, { slug: o.slug, width: o.width, build: x.build }); const file = detailFile(o, v); const tmp = `${file}.presence`; mkdirSync(dirname(file), { recursive: true }); rmSync(tmp, { force: true });
  const r = await (live ? browse : (a, b, fn) => browseLive(a, b, fn, x.url))(o, null, () => run('node', [join(diffDir, 'content-presence.mjs'), x.url, x.build, '--width', String(o.width), '--json', tmp, '--chrome', ...(live ? ['--live-snapshot', live.file] : []), ...o.pass]));
  const p = readJson(tmp); rmSync(tmp, { force: true }); if (!p) throw new Error(`content-presence exit ${r.code}: ${last(r.err)}`);
  const findings = p.findings || []; writeJson(file, { ...v, findings: findings.slice(0, 40), clipped: ((p.eds || {}).clip || {}).groups || [], totals: p.totals });
  console.log(sayPlaces(o, v)); for (const f of findings.slice(0, 20)) console.log(`  ${f.kind}: ${f.msg}`); console.log(`detail ${o.slug} at ${o.width} px: ${findings.length ? `${findings.length} finding(s)${findings.length > 20 ? ', the first 40 in the file' : ''}, missing ${p.totals.missing}, hidden ${p.totals.hidden}` : 'every heading, link, button and text has its place'}`);
  return 0;
}
/** The most a job asks for: 6 hours, on a site of more than 150 pages a day. Stopped after six hours, such a freeze or check is started again and again by somebody who has to notice it. */
const mostFor = (pages) => (pages > LARGE ? DAY_SEC : 21600);
/** A safety net, not an estimate: other jobs may hold the queue, every picture has its own limit, and a stopped check keeps its results. */
export function hintSeconds(pages, widths, browsers, site = pages) { return Math.min(mostFor(Math.max(pages, site)), Math.max(1800, 900 + Math.ceil((pages * widths * 180) / Math.min(browsers, 3)))); }
/** One capture per reference, two at once; a slow machine needs several times the 35 s a capture takes. */
export function freezeHintSeconds(pages, widths, browsers, again = 0, site = pages) { return Math.min(mostFor(Math.max(pages, site)), 900 + again + Math.ceil((pages * widths * 120) / Math.min(browsers, 2))); }
/** How many controls of these pages nobody compared because the time was up on the live page, and which: one line, or ''. Those pages do not pass, for want of an answer. rows = [{ slug, widths }]. Pure. */
export function noTimeLine(rows) {
  const l = rows.flatMap((r) => Object.entries(r.widths || {}).map(([w, x]) => ({ slug: r.slug, w, names: ((x.actions || {}).problems || []).filter((y) => y.there).map((y) => `"${y.control.join(' › ')}"`) }))).map((x) => ({ ...x, n: x.names.length })).filter((x) => x.n).sort((a, b) => b.n - a.n); if (!l.length) return '';
  return `${l.reduce((s, x) => s + x.n, 0)} control(s) not compared, no time left: ${l.slice(0, 6).map((x) => `${x.slug} ${x.w} px (${x.n}: ${some(x.names, 12, ', ')})`).join('; ')}${l.length > 6 ? `; and ${l.length - 6} more pages` : ''}. The live page was loaded again for them, and there was no time either: nobody knows whether ours do the same. Say the number and the names in the report`;
}
/** How many controls of these pages were left to others that are made alike, were used on both sides and all did the same: one line, or ''. Those pages can pass. rows = [{ slug, widths }]. Pure. */
export function alikeLine(rows) {
  const l = rows.flatMap((r) => Object.entries(r.widths || {}).map(([w, x]) => ({ slug: r.slug, w, n: ((x.actions || {}).notes || []).filter((y) => y.detail && y.detail.endsWith(UNUSED.kind)).length }))).filter((x) => x.n).sort((a, b) => b.n - a.n); if (!l.length) return '';
  return `Not checked, ${l.reduce((s, x) => s + x.n, 0)} alike: ${l.slice(0, 6).map((x) => `${x.slug} ${x.w} px (${x.n})`).join(', ')}${l.length > 6 ? ` and ${l.length - 6} more` : ''}. Of every such list three or more were used on both sides, and on the live page these all did the same. The report says this sentence with its number; no script of your own is needed for them`;
}
/** On which pages a part of the live page had not come when it was used, twice: what stands there does was compared with nothing. One line, or ''. Those pages can pass, a run can do nothing about it. rows = [{ slug, widths }]. Pure. */
export function notComeLine(rows) {
  const l = rows.flatMap((r) => Object.entries(r.widths || {}).flatMap(([w, x]) => ((x.actions || {}).notes || []).filter((y) => /had not come when it was used/.test(y.detail || '')).map((y) => `${r.slug} ${w} px: ${y.detail}`)));
  return l.length ? `Not compared, for the live page itself was not complete: ${l.slice(0, 6).join('; ')}${l.length > 6 ? `; and ${l.length - 6} more` : ''}. Whether ours works the same there nobody knows: say so in the report, there is nothing to repair` : '';
}
export function formatSummary(s) {
  const cell = (r) => (!r ? '-' : r.error ? 'error' : `${r.pct == null ? '?' : r.pct.toFixed(2)}${r.pass ? '' : r.owed ? ' owed' : ' ✗'}`);
  const ws = s._provenance.widths;
  return [...(s.state ? [`**${s.state}. The rows of pages it has not judged yet are from before.**`, ''] : []), `# Quick check: ${s.totals.pass} of ${s.totals.pages} pages pass${s.totals.owed ? `, ${s.totals.owed} more: ${OWED}` : ''}`, '', `${s._provenance.stage}, ≤ ${s._provenance.threshold} % at ${ws.join(', ')} px, no overflow, no missing text. ${s._provenance.writtenAt}`, '',
    `| page | ${ws.join(' | ')} | why |`, `|---|${ws.map(() => '---').join('|')}|---|`,
    ...[...s.rows].sort((a, b) => Number(a.pass) - Number(b.pass) || Number(!!a.owed) - Number(!!b.owed) || (b.pct || 0) - (a.pct || 0)).map((r) => `| ${r.slug} | ${ws.map((w) => cell(r.widths[w])).join(' | ')} | ${r.reasons.join('; ').replace(/\|/g, '/')} |`), '',
    ...(s.closed ? [`${closedText(s.closed, s.finalLeft)}.`, ''] : []), ...againText(s.again || []).flatMap((l) => [`${l[0].toUpperCase()}${l.slice(1)}.`, '']), ...(s.left || []).flatMap((x) => [`Left out, neither passed nor failed: ${x.slug}: ${x.why}`, '']),
    ...(s.fromWhere ? [`Note, fails nothing: ${s.fromWhere}.`, ''] : []), ...(noTimeLine(s.rows) ? [`${noTimeLine(s.rows)}.`, ''] : []), ...(alikeLine(s.rows) ? [`${alikeLine(s.rows)}.`, ''] : []), ...(notComeLine(s.rows) ? [`${notComeLine(s.rows)}.`, ''] : []), ...(overLine(s.rows) ? [`${overLine(s.rows)}.`, ''] : []), ...s.rows.map((r) => heightLine(r.slug, r.widths)).filter(Boolean).flatMap((l) => [`Height, fails nothing: ${l}`, '']), ...s.rows.map((r) => spacesLine(r.slug, r.widths)).filter(Boolean).flatMap((l) => [`Hint, fails nothing: ${l}`, '']), ...[...openRepairs(s.rows), ...(s.featureRepairs || [])].flatMap((l) => [l, '']), ...(s.features || []).flatMap((l) => [`Does not work: ${l}`, '']),
    ...[...new Set(s.rows.flatMap((r) => Object.entries(r.widths || {}).flatMap(([w, x]) => [...(x.notes || []), ...tellNotes((x.actions || {}).notes || []).map((n) => `${w}: ${n}`)].map((n) => `Note, fails nothing: ${r.slug}: ${n}`))))].flatMap((l) => [l, ''])].join('\n');
}

// ---- running ---------------------------------------------------------------------------------------------
const children = new Set();
const run = (cmd, args, { quiet = true, heard = null, over = null } = {}) => new Promise((res) => { // over() = nobody needs it any more: it is ended
  const c = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; let err = ''; children.add(c); const asks = over && setInterval(() => { if (over()) c.kill('SIGTERM'); }, 500); c.on('exit', () => { children.delete(c); clearInterval(asks); });
  c.stdout.on('data', (d) => { out += d; if (heard) heard(out); if (!quiet) process.stdout.write(d); }); c.stderr.on('data', (d) => { err += d; });
  c.on('error', (e) => res({ code: 1, out, err: String(e.message) })); c.on('close', (code) => res({ code: code ?? 1, out, err }));
});
async function pool(items, n, fn) { const q = [...items]; await Promise.all(Array.from({ length: Math.max(1, Math.min(n, q.length)) }, async () => { while (q.length) await fn(q.shift()); })); }
const last = (s) => String(s).trim().split('\n').pop() || '';
const outDir = (o) => join(GATES, o.stage === 'prototype' ? 'check-prototype' : 'check');
const tableDir = (o, w) => join(GATES, `${o.stage === 'prototype' ? 'prototypes' : 'all'}-${w}`);

/** One browser job: a place in the project's queue, and its time in the log. */
const browse = (o, what, fn, takes = 1) => withBrowser(fn, { slots: o.browsers, takes, told: (t) => { if (what) log(o, what.step, { ...what, ...t }); } });
/** One that loads the live site: at most LIVE_LOADS in the whole project, however many places there are. */
/** The one retry: one page of the site, opened and closed again. A page that answered before, for that the refused one may be its own matter. */
async function askAgain(o, url) {
  const token = retryLive(url); if (!token) return; const page = answeredPage(url) || livePhase(url).pages.pop() || url; process.env.STARDUST_LIVE_RETRY = token;
  try {
    await browse(o, { step: 'asked again', url: page }, async () => { const front = await frontDoor(); const browser = await front.openBrowser({ mode: o.pass.includes('--headed') ? 'headed' : 'chrome' }); try { const ctx = await front.newLiveContext(browser, { viewport: { width: 1440, height: 900 }, locale: 'en-US', stateUrl: page }); await front.gotoLive(await ctx.newPage(), page, { waitUntil: 'domcontentloaded', source: true }); } finally { await browser.close().catch(() => {}); } });
  } catch { /* its answer stands in the stop file */ } finally { delete process.env.STARDUST_LIVE_RETRY; retryOver(page); }
}
/** `url` = what it loads: when the site refuses a load, those beside it are cut, one page is asked for (lib/live-stop.mjs), and if it answers they come again here. From then on each has the live site for itself. */
const browseLive = (o, what, fn, url, over = null) => { // over() = it needs no place any more: nobody waits for one, and the place that comes is given back at once
  const mine = url.split(/[?#]/)[0]; const known = livePhase(url).pages.includes(mine);
  const turn = async () => {
    for (;;) { // eslint-disable-line no-constant-condition
      const alone = !!livePhase(url).phase; let again = false; let failed = null;
      const r = await withBrowser(async () => { // eslint-disable-line no-await-in-loop
        if (over && over()) return { code: 1 }; const { phase, pages, own } = livePhase(url); if (phase === 'retry' || (phase && !alone)) { again = true; return null; }
        if (phase === 'refused') { await askAgain(o, url); again = true; return null; }
        if (own.includes(mine) || (!known && pages.includes(mine))) return { code: 1, out: '', err: 'the live site refused this page meanwhile, at another width' };
        try { return await browse(o, what, fn); } catch (e) { failed = e; return null; }
      }, { slots: LIVE_LOADS, takes: alone ? LIVE_LOADS : 1, dir: `${QUEUE}-live` });
      const now = livePhase(url); const cut = !again && (failed || (r && r.code)) && now.phase === 'refused' && !now.pages.includes(mine);
      if (again || cut) { await new Promise((ok) => { setTimeout(ok, again ? 300 : 0); }); continue; } // eslint-disable-line no-await-in-loop, no-continue
      tellEnded(url); if (failed) throw failed; return r;
    }
  };
  const it = turn(); if (!over) return it;
  let t = null; return Promise.race([it, new Promise((ok) => { t = setInterval(() => { if (over()) ok({ code: 1 }); }, 500); })]).finally(() => clearInterval(t));
};

const { DAY_SEC, LARGE, siteSize, contentCandidates, deliveredUrl, findFile, answeredPage, liveEnded, livePhase, retryLive, retryOver, siblingPath, stoppedLine } = await import((['../../stardust/scripts/contracts.mjs', '../stardust/contracts.mjs'].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u))).href);
const { DRAWN, drawingUnsure } = await import((['../../stardust/scripts/live-session.mjs', '../stardust/live-session.mjs'].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u))).href);
const frontDoor = () => import((['../../stardust/scripts/browser.mjs', '../stardust/browser.mjs'].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u))).href);
async function siblings() {
  const diff = siblingPath('diff', 'measure-live.mjs');
  if (!diff) throw new Error('the diff scripts are not beside this directory (replica SKILL.md § Setup, step 3)');
  return { diffDir: dirname(diff) };
}

/** The home page, whose menus the others share, then the first page of every type, then every second one, and so on: what is built first can be checked first. Pure. */
export function freezeOrder(pages, home = null) {
  const n = new Map(); return pages.map((p, i) => { const k = p.type || p.slug; n.set(k, (n.get(k) || 0) + 1); return { p, i, turn: home && pathOf(p.url) === home ? 0 : n.get(k) }; }).sort((a, b) => a.turn - b.turn || a.i - b.i).map((x) => x.p);
}

const freezeFile = () => join(GATES, 'check', 'freeze.json');
/** The end of all loads of a site is said once by each process, with what is to be done: the next line of the run's record is what the runner reads. */
const ends = new Set();
function tellEnded(url) {
  const s = liveEnded(url); if (!s || ends.has(s.host)) return s; ends.add(s.host); const first = (s.refusals || [s])[0];
  console.log(`NOW: ${stoppedLine(s)}. Now commit what is there, then end the run: ledger.mjs replica source-fidelity-gate blocked --detail "bot_protection: ${first.url} answered ${String(first.marker).replace(/["`$\\]/g, '')}${s.phase === 'ended' ? ', and then again' : ''}"`); return s;
}
/** What a freeze tells the checks: { running, failed: { '<slug> <width>': why } }. A stopped one is not running. */
/** The freeze as these scripts want it started (own-job.mjs): the hint names the job, not a command that would refuse. */
const FREEZE_JOB = 'the job "run-bg.mjs start --name freeze -- node … check-once.mjs freeze"';
function freezeSays() { const f = readJson(freezeFile()) || {}; return { running: Object.entries(f.running || {}).some(([pid, at]) => alive(Number(pid)) && Date.now() - at < FREEZE_BEAT_MS), failed: f.failed || {}, held: f.held || {} }; }
/** A page is held until its widths were compared: a check must not judge it against a picture that is about to be taken again. */
function hold(slug, on) { const f = readJson(freezeFile()) || {}; const held = { ...f.held }; if (on) held[slug] = process.pid; else delete held[slug]; writeJson(freezeFile(), { ...f, held }); }
function tellChecks(key = null, why = null, done = false) {
  const f = readJson(freezeFile()) || {}; const running = { ...f.running, [process.pid]: Date.now() }; const failed = { ...f.failed };
  if (done) delete running[process.pid]; if (key) { if (why) failed[key] = why; else delete failed[key]; } const held = Object.entries(f.held || {}).filter(([, pid]) => running[pid]); writeJson(freezeFile(), { running, failed, ...(held.length ? { held: Object.fromEntries(held) } : {}) });
}
/** The widths at which the live page's pictures are here and its actions are not: it is judged without them and cannot pass. */
const unrecorded = (o, slug) => (o.stage === 'prototype' ? [] : o.widths.filter((w) => ACTION_WIDTHS.includes(w) && referenceOf(o, slug, w) && !liveActions(o, slug, w)));
/** The language the live page was recorded in; without a record the run's own, as gate-all's pictures. */
const languageOf = (o, slug, w) => { const i = o.pass.indexOf('--locale'); return ((referenceOf(o, slug, w)?.base || {}).flags || {}).locale || (i < 0 ? 'en-US' : o.pass[i + 1]); };
/** What turns by itself on the live page, held from its first turn on (stitch-shot.mjs timers.turns). */
const turnsAt = (o, slug, w) => ((referenceOf(o, slug, w)?.base || {}).timers || {}).turns || [];
/** Was the live record made by another version of these scripts? What it calls visible is something else then, or its photos (`drawn`) or its drawings (`shaders`) are drawn in another way. Its version stands in its first bytes; the whole file is large. */
function olderRecord(dir) {
  const base = readJson(join(dir, 'baseline.json')) || {}; if (untried(base.timers) || base.drawn !== DRAWN || topLost(base) || drawingUnsure(dir, base)) return true;
  const f = join(dir, 'live-snapshot.json'); if (SNAPSHOT_SCHEMA === null || !existsSync(f)) return false; const b = Buffer.alloc(300); const d = openSync(f, 'r'); try { readSync(d, b, 0, 300, 0); } finally { closeSync(d); }
  const v = /"schema": ?(\d+)/.exec(b.toString('utf8')); return !!v && Number(v[1]) !== SNAPSHOT_SCHEMA;
}
/** Why a page cannot be judged yet: its live pictures are not here at one of the widths, or were recorded by another version. null = they are. */
function notFrozen(o, slug) {
  const says = freezeSays(); if (says.running && says.held[slug] && alive(says.held[slug])) return 'its live pictures are still being captured, or its controls used'; const refs = new Map(o.widths.map((w) => [w, referenceOf(o, slug, w)])); const older = o.widths.some((w) => refs.get(w) && olderRecord(refs.get(w).dir)); const chain = o.widths.some((w) => refs.get(w) && untried((refs.get(w).base || {}).timers)); const away = awayOf(slug); const some1 = o.widths.some((w) => refs.get(w)); const ws = o.widths.filter((w) => !refs.get(w) ? !(some1 && away.has(w)) : olderRecord(refs.get(w).dir)); if (!ws.length) return null;
  const { running, failed } = says; const bad = ws.find((w) => failed[`${slug} ${w}`]);
  if (bad) return `its live page was not captured at ${bad} px: ${failed[`${slug} ${bad}`]}${running ? '' : `. Start ${FREEZE_JOB} again`}`;
  return running ? 'its live pictures are still being captured' : older ? `${chain ? "nobody tried whether a timer of its live page turns something (a slider), its pictures may show the second slide" : 'its live pictures were recorded by another version of these scripts'}: start ${FREEZE_JOB}, it records them again` : `no live pictures yet: start ${FREEZE_JOB}`;
}

const againFile = () => join(GATES, 'check', 'frozen-again.json');
/** One line for people: which references were taken again, and which stay different. */
export const againText = (all) => [...[['taken again, the live page shows this on some loads only', all.filter((x) => x.elements && x.taken)], ['unlike the other widths, also after a new load', all.filter((x) => x.elements && !x.taken)]].filter(([, x]) => x.length).map(([t, x]) => `live pictures ${t}: ${x.map((y) => `${y.slug} ${y.width} (${y.elements.map((e) => `${e.name} ${e.show === y.taken ? 'there' : 'missing'}`).join(', ')}${y.other ? '; something else had changed too' : ''})`).join('; ')}`), ...errorLines(all)];
/** A new load is the reference of a page × width now. */
const adopt = (from, dir, w) => { for (const n of ['baseline.png', 'live-snapshot.json', 'baseline.json']) copyFileSync(picture(join(from, n)), join(dir, n)); if (ACTION_WIDTHS.includes(w)) { rmSync(join(dir, 'actions'), { recursive: true, force: true }); renameSync(join(from, 'actions'), join(dir, 'actions')); } };
const OWN_PAGE = ['../../stardust/scripts/own-page.mjs', '../stardust/own-page.mjs'].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u));
const OWN_JOB = ['../../stardust/scripts/own-job.mjs', '../stardust/own-job.mjs'].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u)); // older copies of the scripts lack it: then nothing is refused
const ownPage = () => { if (!OWN_PAGE) throw new Error('own-page.mjs not found: the stardust scripts beside these are older. Copy them again to stardust/scripts/stardust/ (skills/stardust/SKILL.md § Setup)'); return import(OWN_PAGE.href); };
/** The widths at which the live server gives a sister site's page and no other: they have no live picture and are not judged, the page cannot pass. → Map width → the host or words it came with */
const awayOf = (slug) => new Map(readJson(join(CURRENT, 'other-site.json'), []).filter((r) => r.open && r.slug === slug && r.at !== 'saved').map((r) => [Number(r.at), r.host || `"${r.words.here.join('", "')}"`]));
const AWAY = (what) => `not judged: the live server gives another site's page at this width (${what})`;
const CURRENT = 'stardust/current';
/** What a frozen page says of itself (own-page.mjs), or null. */
const frozenSays = (own, dir) => { const s = readJson(join(dir, 'live-snapshot.json')); return s && s.dom ? own.saidInDom(s.dom) : null; };
/** A reference that is another site's page is no reference: what was taken of the live page goes, what else is in the folder stays. */
const dropReference = (dir) => { for (const f of readdirSync(dir)) if (/^(baseline\.|live-snapshot|rechecks\.json|actions|ref-|recheck|states)/.test(f)) rmSync(join(dir, f), { recursive: true, force: true }); };
/**
 * The live server answered with a page of another site (own-page.mjs), or gave one page with other words at one width, or when it was saved.
 *   foreign(p, w, dir)  → the other host that this new reference names, or null. Then it is not used
 *   unlike(p)           → once all widths of a page are there: what of it says something else than most, [{ p, w, words }] (that width is no reference from then on) or [{ p, words }] (the saved page)
 *   load(x), done(x)    load such a one again; done says what became of it → is the width without a reference?
 * All of them are loaded again by the freeze after all other pages (own-page.mjs loadAgain).
 */
async function sisterSites(o, state, pages, take) {
  const own = await ownPage(); const record = own.record(CURRENT); const rows = new Map((state.pages || []).map((p) => [p.slug, p])); const files = join(CURRENT, 'pages');
  const refusals = new Set(); const saved = own.savedPages(files); const seen = new Map(); const asked = pages[0].url; const dirAt = (p, w) => (referenceOf(o, p.slug, w) || {}).dir;
  const sure = () => own.namesOwn([...(saved.size ? saved : seen).values()], asked);
  const foreign = (p, w, dir) => {
    const s = frozenSays(own, dir); if (!s) return null; seen.set(`${p.slug} ${w}`, s); const host = sure() ? own.otherHost(s, p.url) : null; const kept = host && record.accepted(rows.get(p.slug), p.slug, host, s, p.url); const no = own.refused(rows.get(p.slug), host, s, p.url); if (no && !refusals.has(p.slug)) { refusals.add(p.slug); console.log(`freeze ${p.slug}: ${no}`); } if (host && !kept) return host; if (kept || (record.of(p.slug, w) || {}).tries) record.put(p.slug, w, kept || null); return null;
  };
  const loadsOf = (p) => new Map(o.widths.map((w) => [w, dirAt(p, w)]).filter(([, d]) => d).map(([w, d]) => [w, frozenSays(own, d)]).filter(([, s]) => s));
  const said = (x) => ({ url: x.p.url, words: { here: x.words.here, there: x.words.there } }); const once = new Set(); const first = (p, at) => { const k = `${p.slug} ${at}`; const is = !once.has(k); once.add(k); return is; };
  const words = (x) => `"${x.words.here.join('", "')}", elsewhere "${x.words.there.join('", "')}"`;
  const unlike = (p) => {
    const loads = loadsOf(p); if (loads.size < 3) return []; const odd = own.oddOnes(loads); if (!odd) return []; // each load says something else: the page means it so
    for (const w of loads.keys()) { const r = record.of(p.slug, w); if (r && r.words && !odd.some((x) => x.key === w)) record.put(p.slug, w, null); }
    const most = odd.length && [...loads].find(([k]) => !odd.some((y) => y.key === k))[1]; const l = [];
    for (const { key: w, here, there } of odd) {
      const was = record.of(p.slug, w); const dir = dirAt(p, w); const x = { p, w, dir, most, words: { here, there }, tries: [], at: Date.parse((readJson(join(dir, 'baseline.json')) || {}).capturedAt) || 0 }; const meant = record.meant(rows.get(p.slug), w);
      if ((was && was.kept) || !first(p, w)) continue; if (meant && was && was.words) { record.put(p.slug, w, { ...said(x), kept: meant }); console.log(`freeze ${p.slug} ${w}: the live page says ${words(x)}: kept, ${meant}`); continue; }
      dropReference(dir); record.put(p.slug, w, { ...said(x), open: true }); l.push(x);
    }
    const s = saved.get(p.slug); if (odd.length || !s) return l; const d = [...loads.values()].map((x) => own.differ(s, x));
    if (!d.every(Boolean)) { const r = record.of(p.slug, 'saved'); if (r && r.words) record.put(p.slug, 'saved', null); return []; }
    return record.of(p.slug, 'saved') || !first(p, 'saved') ? [] : [{ p, words: d[0], tries: [], at: statSync(join(files, `${p.slug}.html`)).mtimeMs }];
  };
  const loadWidth = async (x) => {
    const { p, w, dir } = x; const aside = join(dir, 'again'); rmSync(aside, { recursive: true, force: true }); const r = await take(p, w, aside, { again: x.tries.length + 1 }); const s = r.code === 0 && frozenSays(own, aside); x.last = !!s && (!ACTION_WIDTHS.includes(w) || !!actionRecord(join(aside, 'actions'))); if (!x.last) return undefined;
    const host = sure() ? own.otherHost(s, p.url) : null; if (host || own.differ(s, x.most)) return host || 'other words'; adopt(aside, dir, w); return null;
  };
  /** Saved pages of another site: gone, and asked for again with the rest. */
  const gone = own.dropSaved(CURRENT, saved, [...rows.values()], asked).filter((x) => rows.has(x.slug)).map((x) => ({ p: rows.get(x.slug), gone: x.host, tries: [], at: 0, why: x.why }));
  for (const x of gone) console.log(`NOW: the saved page ${x.p.slug} was a page of ${x.gone} and is removed: do not take its content from it. ${x.why || 'It is asked for again'}`);
  const loadSaved = async ({ p, gone: from }) => {
    const tmp = join(GATES, 'check', 'saved-again'); rmSync(tmp, { recursive: true, force: true }); const crawl = ['../../extract/scripts/crawl.mjs', '../extract/crawl.mjs'].map((f) => new URL(f, import.meta.url)).find((u) => existsSync(u)); if (!crawl) return undefined;
    try {
      await browseLive(o, { step: 'saved page again', slug: p.slug }, () => run('node', [fileURLToPath(crawl), '--url', p.url, '--pages', p.url, '--out', tmp, '--concurrency', '1']), p.url); const name = (existsSync(join(tmp, 'pages')) ? readdirSync(join(tmp, 'pages')) : []).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)); const at = (k, f) => join(k, f); const was = readJson(join(files, `${p.slug}.json`));
      const s = name.length === 1 ? own.savedPages(join(tmp, 'pages')).get(name[0]) : null; if (!s || (!was && !from)) return undefined; const far = sure() && own.otherHost(s, p.url); if (from && far) return far; if ([...loadsOf(p).values()].some((x) => own.differ(s, x)) || (sure() && own.otherHost(s, p.url))) return 'other words';
      const now = readJson(at(tmp, `pages/${name[0]}.json`)); const shot = `assets/screenshots/${p.slug}.png`; if (now.screenshot && existsSync(at(tmp, now.screenshot))) { mkdirSync(join(CURRENT, 'assets/screenshots'), { recursive: true }); copyFileSync(at(tmp, now.screenshot), at(CURRENT, shot)); now.screenshot = shot; } else now.screenshot = was ? was.screenshot : null;
      copyFileSync(at(tmp, `pages/${name[0]}.html`), join(files, `${p.slug}.html`)); writeJson(join(files, `${p.slug}.json`), { ...now, slug: p.slug, renderedHtml: `pages/${p.slug}.html` }); saved.set(p.slug, s); return null;
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  };
  const done = (x) => {
    const { p, w } = x; const n = x.tries.length + (x.own ? 1 : 0); log(o, 'other words', { slug: p.slug, width: w || 'saved', taken: !!x.own, loads: n });
    if (x.gone) { record.put(p.slug, 'saved', x.own ? null : { url: p.url, host: x.gone, tries: x.tries, open: true }); console.log(`NOW: the saved page ${p.slug} ${x.own ? `is the site's own now: take its content from ${join(files, `${p.slug}.html`)}` : `stays a page of ${x.gone}, loaded again ${n} times: NOT captured`}`); return !x.own; }
    if (!w) {
      if (!x.own) record.put(p.slug, 'saved', said(x));
      console.log(`${x.own ? '' : 'NOW: '}the saved page ${p.slug} said ${words(x)}; ${x.own ? `loaded again it says what all widths say: ${join(files, `${p.slug}.html`)} is new, take its content from there` : `loaded again ${n} times it stays unlike them. Its content is taken from the saved page: see which of the two is right, and say it in the report`}`); return false;
    }
    const aside = join(x.dir, 'again'); const kept = !x.own && x.last ? record.meant(rows.get(p.slug), w) : null; if (kept) adopt(aside, x.dir, w); rmSync(aside, { recursive: true, force: true }); record.put(p.slug, w, x.own ? null : { ...said(x), ...(kept ? { kept } : { open: true }) });
    console.log(`${x.own || kept ? '' : 'NOW: '}freeze ${p.slug} ${w}: the live page said ${words(x)}; loaded again ${n} time(s) it ${x.own ? 'says what the other widths say: that is the reference' : `stays unlike the other widths: ${kept ? `kept, ${kept}` : 'NOT captured, the page is judged at the others and cannot pass'}`}`); return !x.own && !kept;
  };
  const load = (x) => (x.w ? loadWidth(x) : loadSaved(x)); return { own, record, foreign, unlike, words, gone, load, done };
}
/** Is a new load a state of the page: the site's own page, with its words, and whole? `own` = own-page.mjs. */
const isState = (own, url, dir, from) => { const [a, b] = [dir, from].map((d) => frozenSays(own, d)); return !!a && !!b && own.otherHost(b, url) === own.otherHost(a, url) && !own.differ(a, b) && asWhole(dir, from); };
/** reference.mjs's comparison of two live pictures. */
const comparing = async () => (await import(pathToFileURL(join(HERE, 'reference.mjs')).href)).realDeps.compare;
/**
 * All widths of a page are frozen: where one shows an element the others do not, or lacks one they have, it is loaded again, AGAIN_MAX times at most, and
 * taken when it shows what most widths show and is the first one in everything else. Before anything was judged only. An element that stayed
 * at two pages is there at some widths on purpose (`stays`: { name: Set of pages }): nobody asks for it again.
 */
/** Places of a page with several designs, one seen (designs.mjs), that the live page was not seen to leave as they are. → { open: { width: places }, toWatch } */
function severalDesigns(o, slug) {
  if (o.stage === 'prototype') return { open: {}, toWatch: [] };
  return unsettled(Object.fromEntries(o.widths.map((w) => { const d = referenceDirs(o, slug, w).find((x) => existsSync(join(x, 'live-snapshot.json'))); return [w, d ? placesOf(readJson(join(d, 'live-snapshot.json'))) : []]; })), readJson(seenFile(outDir(o), slug)));
}
/** One more load of the live page, untouched, where there is such a place: does it change by itself, and to what? Kept for every check and for the page file. Never throws: what nobody saw stays open. */
async function watchLive(o, p) {
  const { toWatch } = severalDesigns(o, p.slug); if (!toWatch.length) return; const file = seenFile(outDir(o), p.slug); const front = await frontDoor(); const v = (k) => { const i = o.pass.indexOf(k); return i < 0 ? [] : list(o.pass[i + 1]); };
  try {
    const { PNG } = await import('pngjs');
    await browseLive(o, { step: 'watch', slug: p.slug, places: toWatch.length }, async () => {
      const browser = await front.openBrowser({ mode: o.pass.includes('--headed') ? 'headed' : 'chrome' });
      try {
        for (const width of new Set(toWatch.map((x) => x.width))) {
          const ctx = await front.newLiveContext(browser, { viewport: { width, height: 900 }, locale: languageOf(o, p.slug, width), stateUrl: p.url }); const page = await ctx.newPage();
          await openToWatch(page, () => front.gotoLive(page, p.url, { waitUntil: 'domcontentloaded', settleMs: 0, source: true }), (x) => (o.pass.includes('--no-dismiss') ? null : front.dismissOverlays(x, { extra: [...v('--consent'), ...v('--dismiss')] })));
          const mine = toWatch.filter((x) => x.width === width); const said = await watchLivePlaces(page, mine, { alive: () => tellChecks() }); await ctx.close();
          const was = ((readJson(file) || {}).places || []).filter((x) => !said.some((y) => y.key === x.key)); const at = new Date().toISOString(); const now = said.map(({ shots, ...x }) => {
            const { name } = mine.find((m) => m.key === x.key); if (!shots) return { ...x, name, width, at }; const files = shots.map((png, i) => `${p.slug}-${createHash('sha1').update(x.key).digest('hex').slice(0, 8)}-${i + 1}.png`);
            mkdirSync(dirname(file), { recursive: true }); shots.forEach((png, i) => writeFileSync(join(dirname(file), files[i]), PNG.sync.write(png))); return { ...x, name, shots: files, width, at };
          });
          writeJson(file, { url: p.url, places: [...was, ...now] });
          for (const x of now) console.log(`freeze ${p.slug}: several designs in one place, ${x.name}: ${x.after ? `the live page changes it by itself, seen after ${x.after} s. Build the change: ${x.shots.length} design(s) in ${dirname(file)}/${x.shots[0]}${x.shots.length > 1 ? ' and the next' : ''}` : x.lost ? 'NOT WATCHED, the live page ends before it now: look at it by hand' : `watched, ${STOOD_STILL}`}`);
        }
      } finally { await browser.close().catch(() => {}); }
    }, p.url);
  } catch (e) { console.log(`freeze ${p.slug}: a place with several designs could not be watched: ${last(e.message.split('\n')[0])}`); }
}

/** A width at which the live page showed an error (error-page.mjs) is loaded once more, a minute after its first picture, before anything of the page was judged. */
async function errorAgain(o, p, capture) {
  if (o.stage === 'prototype' || o.widths.length < 2 || readJson(againFile(), []).some((x) => x.slug === p.slug && x.error) || existsSync(join(outDir(o), 'pages', `${p.slug}.json`))) return;
  const dirs = new Map(o.widths.map((w) => [w, (referenceOf(o, p.slug, w) || {}).dir]).filter(([, d]) => d)); const read = (d) => errorTexts(readJson(join(d, 'live-snapshot.json')) || {});
  for (const { width: w, words } of errorWidths(new Map([...dirs].map(([k, d]) => [k, read(d)])))) {
    const dir = dirs.get(w); console.log(`freeze ${p.slug} ${w}: the live page shows an error ("${words[0].slice(0, 80)}"), as the other widths do not. It is captured once more in a minute`);
    await waitFrom(Date.parse((readJson(join(dir, 'baseline.json')) || {}).capturedAt) || Date.now(), () => tellChecks()); const aside = join(dir, 'again'); rmSync(aside, { recursive: true, force: true });
    const r = await capture(p, w, aside, { again: 1 }); const taken = r.code === 0 && (!ACTION_WIDTHS.includes(w) || !!actionRecord(join(aside, 'actions'))) && !read(aside).length; if (taken) { forget(dir); adopt(aside, dir, w); } rmSync(aside, { recursive: true, force: true });
    writeJson(againFile(), [...readJson(againFile(), []), { slug: p.slug, width: w, error: words, taken, loads: 1 }]);
  }
}

async function sameState(o, p, capture, stays) {
  const done = readJson(againFile(), []); if (o.stage === 'prototype' || o.widths.length < 3 || done.some((x) => x.slug === p.slug && x.elements) || existsSync(join(outDir(o), 'pages', `${p.slug}.json`))) return;
  const refs = Object.fromEntries(o.widths.map((w) => [w, referenceOf(o, p.slug, w)])); if (!Object.values(refs).every((x) => x && x.pending)) return;
  const read = (d) => elementsOf((readJson(join(d, 'live-snapshot.json')) || {}).dom); const pages = Object.fromEntries(o.widths.map((w) => [w, read(refs[w].dir)])); if (!Object.values(pages).every((x) => x.size)) return;
  for (const [width, all] of Object.entries(minority(comesAndGoes(pages)))) {
    const w = Number(width); if (done.some((x) => x.slug === p.slug && x.width === w && x.error && !x.taken)) continue; const asked = all.filter((x) => !stays[nameOf(x.at)] || stays[nameOf(x.at)].size < 2 || stays[nameOf(x.at)].has(p.slug)); if (!asked.length) continue; const { dir } = refs[w]; const aside = join(dir, 'again'); let taken = false; let other = false; let loads = 0;
    while (!taken && loads < AGAIN_MAX) {
      loads += 1; rmSync(aside, { recursive: true, force: true }); const r = await capture(p, w, aside, { again: loads }); if (r.code !== 0 || (ACTION_WIDTHS.includes(w) && !actionRecord(join(aside, 'actions')))) continue;
      const x = newLoad(pages[w], read(aside), asked); if (x === 'other') other = true; const compare = await comparing(); if (x !== 'taken') { if (x === 'other' && isState(await ownPage(), p.url, dir, aside)) keepState(dir, aside, compare); continue; } taken = true;
      keepState(aside, dir, compare); const was = join(aside, 'states'); if (existsSync(was)) { forget(dir); renameSync(was, join(dir, 'states')); } // the one it replaces is a state of the page too
      adopt(aside, dir, w);
    }
    rmSync(aside, { recursive: true, force: true }); if (!taken && !other) for (const n of new Set(asked.map((x) => nameOf(x.at)))) (stays[n] = stays[n] || new Set()).add(p.slug);
    writeJson(againFile(), [...readJson(againFile(), []), { slug: p.slug, width: w, elements: asked.map((x) => ({ name: nameOf(x.at), show: x.show })), taken, ...(!taken && other ? { other } : {}), loads }]);
  }
}

/** The services the live pages ask, from the capture, on one list before the first block is built. It stops nothing. */
async function tellServices() {
  const file = ['../../dynamics/scripts/services.mjs', '../dynamics/services.mjs'].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u)); if (!file) return;
  try { const s = (await import(file.href)).writeServices(); if (s.all.length) console.log(`the live pages ask ${s.all.length} services: ${s.out}, read it when you write the feature list`); } catch (e) { console.log(`the services could not be read: ${e.message}`); }
}
/** The home page alone first: what was built for the others before its first check cost it 2 to 6 minutes. Said once, while it was never checked. Pure. */
export const homeFirst = (slug) => `NOW: the home page has its live pictures. Write only what it needs: shared styles, header, footer and its blocks (page-file.mjs ${slug} says what is on it). Publish this one document, with nav and footer, and check it alone: --only ${slug}. Where it lists other pages (the latest news), publish those it shows, not all. The cookie panel, the other blocks and the importers come after its first check`;
/** The customer's own files behind links come along with the live pictures, one at a time in the same queue (site-files.mjs). What it says is passed on; no capture waits for it or fails by it. */
async function takeFiles(state, page) {
  const r = await run('node', [join(HERE, 'site-files.mjs'), '--source', (state.site || {}).originUrl || page.url]); if (r.code) { console.log(`freeze: the files behind links could not be taken: ${last(r.err) || `exit ${r.code}`}. Call site-files.mjs yourself`); return; }
  for (const l of r.out.trim().split('\n')) if (l && !/^site-files: 0 file/.test(l)) console.log(l);
}
async function freeze(o) {
  const state = readJson(o.state); if (!state) throw new Error(`${o.state} not found`);
  const pages = (state.pages || []).filter((p) => p && p.url && p.slug && !p.duplicateOf && (!o.only || o.only.includes(p.slug)));
  if (!pages.length) throw new Error('no page with a url to freeze');
  await tellServices();
  const home = homeOf(state); const used = o.widths.filter((w) => ACTION_WIDTHS.includes(w)); const wide = [...used, ...o.widths.filter((w) => !used.includes(w))];
  // the point from which there is something to check: the first page of every type is ready
  const order = freezeOrder(pages, home); const types = new Set(); const firsts = new Map(order.filter((p) => { const k = p.type || p.slug; if (types.has(k)) return false; types.add(k); return true; }).map((p) => [p.slug, o.widths.length])); let open = firsts.size < order.length ? firsts.size : -1;
  const readyNow = (p, wrong = false) => { if (!firsts.has(p.slug)) return; if (wrong) firsts.delete(p.slug); else firsts.set(p.slug, firsts.get(p.slug) - 1); if (!firsts.get(p.slug)) open -= 1;
    if (firsts.get(p.slug) === 0 && pathOf(p.url) === home && order.length > 1 && o.stage !== 'prototype' && !existsSync(join(outDir(o), 'pages', `${p.slug}.json`))) console.log(homeFirst(p.slug)); if (!open && firsts.size) { open = -1; console.log(`NOW: the first page of every type has its live pictures. Check these as soon as they are built, the rest is captured meanwhile: --only ${[...firsts.keys()].join(',')}`); } };
  const jobs = order.flatMap((p) => (pathOf(p.url) === home ? wide : o.widths).map((w) => ({ p, w }))); let bad = 0; let reused = 0; let later = 0; let forms = 0; const menus = []; tellChecks();
  /** A picture that is here already is looked at in this process, by the rules of reference.mjs: a start of Node for each, and a place in the queue, cost minutes on a large site. → its line, or null */
  let rules = null; const isHere = async (args) => {
    try { rules ||= await Promise.all(['reference.mjs', 'stitch-shot.mjs'].map((f) => import(pathToFileURL(join(HERE, f)).href))); const [R, S] = rules; let last1 = []; const once = (f) => { if (last1[0] !== f) last1 = [f, R.realDeps.readJson(f)]; return last1[1]; };
      return R.reuse(R.parseArgs(args), { ...R.realDeps, readJson: once, note: () => {}, baselineCheck: (dir, a) => S.baselineStatus(dir, a) }).kept?.line || null; } catch { return null; }
  };
  const take = async (p, w, into, more = {}, known = false, missing = null) => {
    const args = ['freeze', p.url, into, '--width', String(w), '--captures', '1', '--hold-timers', '--when-still', ...(o.pass.includes('--locale') ? [] : ['--locale', 'en-US']), ...o.pass, ...(ACTION_WIDTHS.includes(w) ? ['--actions', '--menus', join(GATES, 'menus'), '--page', p.slug, ...(missing ? ['--missing', missing] : [])] : [])];
    const line = known && await isHere(args); if (line) return { code: 0, out: `${line}\n`, err: '' };
    const r = await browseLive(o, known ? null : { step: 'capture', slug: p.slug, width: w, ...more }, () => run('node', [join(HERE, 'reference.mjs'), ...args]), p.url); for (const l of new Set(r.err.match(/cookie step: .*/g))) console.log(`freeze ${p.slug} ${w}: ${l}`); return r;
  };
  const missing = new Map(order.map((p) => [p.slug, o.widths.length])); const stays = {}; if (o.stage !== 'prototype') for (const p of order) if (!existsSync(join(outDir(o), 'pages', `${p.slug}.json`))) hold(p.slug, true);
  const told = new Set(); const sites = await sisterSites(o, state, order, take); const again = [...sites.gone]; const asking = new Map(); // what is loaded again after all others, and how much of a page that is
  /** A capture that failed is said at once: `run-bg.mjs wait` returns at a NOW line, one per page. */
  const say = (p, w, what) => { console.log(`${told.has(p.slug) ? '' : 'NOW: '}freeze ${p.slug} ${w}: ${what}`); told.add(p.slug); };
  /** The site answered with a block page: said once, and nothing of it is loaded any more. What is not captured yet ends here. */
  let ended = false; const halted = (p, w) => { const s = tellEnded(p.url); if (!s) return false; bad += 1; tellChecks(`${p.slug} ${w}`, stoppedLine(s)); ended = true; return true; };
  /** A page that the site refused is left out at once at all its widths. Was it a plain 403 while other pages are given, it is its own: never loaded again, and named. Was it a wall, it is asked for once more as the very last. */
  const refusedNow = (p) => { const { phase, pages: l } = livePhase(p.url); return phase !== null && phase !== 'ended' && l.includes(p.url.split(/[?#]/)[0]); }; const ownRefusal = (p) => livePhase(p.url).own.includes(p.url.split(/[?#]/)[0]); const barred = new Map();
  /**
   * The live page can be used in another load than that of its picture (a restarted freeze), and a list can come in one and not in the other. Then what it does would be compared with nothing, and nobody would know. The page
   * is used once more, in one load more; not where the site has shown an error page. What is missing again stays in the record (`notCome`) and is said of the page: no fault of ours, and no pass in silence.
   */
  const cameLate = async (p, w, dir, capture) => {
    const f = join(dir, 'actions', 'record.json'); const rec = readJson(f); if (!rec || rec.notCome) return; const snap = readJson(join(dir, 'live-snapshot.json')) || {}; const items = snap.probes?.contentPresence?.inv?.items; const lacks = (r) => notCome(items, r);
    let l = lacks(rec); if (l.length && !errorTexts(snap).length && !readJson(againFile(), []).some((x) => x.error)) {
      const aside = join(dir, 'actions-only'); rmSync(aside, { recursive: true, force: true }); await capture(aside, false); const next = actionRecord(join(aside, 'actions')); const m = next && lacks(next);
      if (m && m.length < l.length) { l = m; rmSync(join(dir, 'actions'), { recursive: true, force: true }); renameSync(join(aside, 'actions'), join(dir, 'actions')); } rmSync(aside, { recursive: true, force: true });
      log(o, 'used again', { slug: p.slug, width: w, lacked: lacks(rec).length, left: l.length }); console.log(`freeze ${p.slug} ${w}: a part of the live page had not come when it was used. It was used once more: ${l.length ? `${sayNotCome(l)}. What it does stays not compared` : 'now it is there'}`);
    }
    writeJson(f, { ...readJson(f), notCome: l.slice(0, 60) });
  };
  const placeOf = (p, w) => { const archetype = join(GATES, `${p.slug}-${w}`); return o.stage === 'prototype' || existsSync(join(archetype, 'baseline.json')) ? archetype : join(GATES, `all-${w}`, p.slug); };
  const left = leavers({ listed: (state.pages || []).filter((p) => p && p.url && !p.duplicateOf).length, isHome: (p) => o.stage === 'prototype' || pathOf(p.url) === home, say, state: o.state, out: outDir(o) }); // pages the live site took away
  /** → 'pictures' or 'actions' when the page stopped advancing before it had them: it is taken once more, alone. `again` = that time. */
  const frozen = async ({ p, w }, again = false) => {
    if (!again && left.waits(p.slug)) return { gone: true };
    if (ACTION_WIDTHS.includes(w) && pathOf(p.url) !== home) await Promise.all(menus); // the home page's menus first: the others share them
    const dir = placeOf(p, w);
    const had = existsSync(join(dir, 'baseline.json')); if (!had && halted(p, w)) return null; if (!had && !again && refusedNow(p)) return { refused: true }; mkdirSync(dir, { recursive: true });
    const acts = ACTION_WIDTHS.includes(w); const at = () => (readJson(join(dir, 'baseline.json')) || {}).capturedAt; const was = at();
    const capture = (into, known) => take(p, w, into, {}, known);
    const r = await capture(dir, had); if (r.code !== 0 && halted(p, w)) return null; if (r.code !== 0 && refusedNow(p)) return { refused: true }; if (left.says(p, w, r)) return { gone: true }; if (had && was !== at()) forget(dir); let said = r.err; const host = r.code === 0 ? sites.foreign(p, w, dir) : null;
    if (host) { // another site's page: no reference. Its menus are nobody's either
      dropReference(dir); const m = join(GATES, 'menus'); if (acts && existsSync(m)) for (const f of readdirSync(m)) if (f.startsWith(`${w}-`) && (readJson(join(m, f)) || {}).page === p.slug) rmSync(join(m, f));
      log(o, 'other site', { slug: p.slug, width: w, host }); if (!again) say(p, w, `NOT captured yet: the live server answered with a page of ${host}. It is asked for again after the others; until then the page is not judged, do not wait for it`); return { host };
    }
    // a reference from before actions were recorded, or one in which an arrow had not had its time and ours does nothing there: one load for them alone.
    // So for one in which a control left the page by a script before the others were used: now that it is known it is used last. Once
    const first = acts && actionRecord(join(dir, 'actions')); const cut = (x) => (x && x.left && x.left.lost) || 0; const cutShort = first && !first.again && cut(first) > 0 && (first.leavers || []).length > 0; const unseen = first && !first.again && ((((readJson(join(outDir(o), 'pages', `${p.slug}.json`)) || {}).widths || {})[w] || {}).actions?.problems || []).some((x) => x.what === ONCE_MORE);
    if (r.code === 0 && acts && (cutShort || ((!first || unseen) && was && was === at()))) {
      const aside = join(dir, 'actions-only'); rmSync(aside, { recursive: true, force: true }); const x = await capture(aside, false); said = x.err;
      const next = x.code === 0 && actionRecord(join(aside, 'actions')); if (cutShort && !unseen && !(next && cut(next) < cut(first))) { const f = join(dir, 'actions', 'record.json'); writeJson(f, { ...readJson(f), again: true }); } else if (next) { rmSync(join(dir, 'actions'), { recursive: true, force: true }); renameSync(join(aside, 'actions'), join(dir, 'actions')); later += 1; const f = join(dir, 'actions', 'record.json'); if (unseen || cutShort) writeJson(f, { ...readJson(f), again: true }); } rmSync(aside, { recursive: true, force: true });
    }
    const noActions = r.code === 0 && acts && !actionRecord(join(dir, 'actions'));
    if (noActions && halted(p, w)) return null;
    if (!again && (r.code === 124 || (noActions && /actions not recorded: (STUCK|REFUSED)/.test(said)))) {
      log(o, 'capture stuck', { slug: p.slug, width: w, actions: !!noActions }); say(p, w, `NOT captured yet: ${noActions ? 'its pictures are there, its menus and actions are not' : 'the live page stopped advancing'}. It is taken once more by itself, alone${noActions ? '; its pictures can be judged' : '; until then the page is not judged, do not wait for it'}`); return noActions ? 'actions' : 'pictures';
    }
    if (r.code === 0 && acts && !noActions && o.stage !== 'prototype') await cameLate(p, w, dir, capture);
    if (noActions) { bad += 1; const why = (said.match(/actions not recorded: .*/) || ['no reason given'])[0]; tellChecks(`${p.slug} ${w}`, why); say(p, w, `its actions are not recorded, its pictures can be judged, but it cannot pass before you start freeze again and they are: ${why}`); } else if (r.code === 0) {
      tellChecks(`${p.slug} ${w}`); if (had) reused += 1; const x = acts && actionRecord(join(dir, 'actions')); if (x) forms += x.forms.length;
      for (const f of readdirSync(dir)) if (/^ref-(\d|diff-).*\.(png|capture\.json)$/.test(f)) rmSync(join(dir, f), { force: true }); }
    else { bad += 1; const why = last(r.out) || last(r.err); tellChecks(`${p.slug} ${w}`, why || `exit ${r.code}`); say(p, w, `exit ${r.code} ${why}`); }
    return null;
  };
  const watches = []; const settled = async (p) => { if (liveEnded(p.url)) { hold(p.slug, false); return; } try { await errorAgain(o, p, take); await sameState(o, p, take, stays); } finally { watches.push(watchLive(o, p).then(() => keepSmall(o, p.slug)).finally(() => hold(p.slug, false)).then(() => keepEarlier(o, order)).then(() => tellUnsafe(o))); } }; // beside the captures of the other pages: only this one is not judged meanwhile
  const review = async (p) => {
    const l = sites.unlike(p); if (!l.length) { await settled(p); return; } asking.set(p.slug, l.length); again.push(...l); readyNow(p, true);
    for (const x of l.filter((y) => y.w)) say(p, x.w, `NOT captured yet: the live page says ${sites.words(x)}. It is asked for again after the others; until then the page is not judged, do not wait for it`);
  };
  const counted = o.stage === 'prototype' ? () => {} : captures((state.pages || []).filter((p) => p && p.url && p.slug && !p.duplicateOf), o.widths, (slug, w) => !!referenceOf(o, slug, w), undefined, () => sizeOf(o));
  const taken = async (p) => { missing.set(p.slug, missing.get(p.slug) - 1); if (!missing.get(p.slug)) { left.back(p.slug); await review(p); counted(p.slug); } };
  const wrong = (j, { host }) => { again.push({ ...j, host, at: Date.now(), tries: [] }); sites.record.put(j.p.slug, j.w, { url: j.p.url, host, tries: [], open: true }); readyNow(j.p, true); };
  const bar = (j) => { if (!barred.has(j.p.slug)) { barred.set(j.p.slug, []); say(j.p, j.w, `NOT captured: the live site refused this page (${ownRefusal(j.p) ? 'HTTP 403). Where it gives other pages, this one is not loaded again in this run and is listed: do not build it' : 'a wall). Where it gives others again, this one is asked for once more after them'}; do not wait for it`); } barred.get(j.p.slug).push(j); readyNow(j.p, true); };
  let files = null; for (const some of [jobs.filter((j) => firsts.has(j.p.slug)), jobs.filter((j) => !firsts.has(j.p.slug))]) { // what got stuck is taken again before the other pages of a type, not after them all
    const slow = [];
    await pool(some, Math.min(LIVE_LOADS, o.browsers), (j) => { const r = frozen(j); if (pathOf(j.p.url) === home && ACTION_WIDTHS.includes(j.w)) menus.push(r); return r.then(async (lacks) => { if (lacks && lacks.gone) { readyNow(j.p, true); return; } if (lacks && lacks.refused) { bar(j); return; } if (lacks && lacks.host) { wrong(j, lacks); return; } if (lacks) slow.push({ ...j, lacks }); if (lacks !== 'pictures') { await taken(j.p); readyNow(j.p, !referenceOf(o, j.p.slug, j.w)); } }); }); // two at once: the live site is visited slowly
    for (const j of slow) { const x = await frozen(j, true); if (x && x.gone) readyNow(j.p, true); else if (x && x.refused) bar(j); else if (x) wrong(j, x); else if (j.lacks === 'pictures') { await taken(j.p); readyNow(j.p, !referenceOf(o, j.p.slug, j.w)); } }
    if (!files && o.stage !== 'prototype' && !ended) files = takeFiles(state, pages[0]); // once there is something to check, beside the rest
  }
  if (ended) again.length = 0;
  if (again.length) console.log(`NOW: freeze: all other pages are captured, check them. ${again.length} that came from another site or said something else (${[...new Set(again.map((x) => x.p.slug))].join(', ')}) are asked for again meanwhile: ${sites.own.TRIES} times at most, ${Math.round(sites.own.BETWEEN_MS / 1000)} s apart, one at a time`);
  await sites.own.loadAgain(again, async (j) => {
    if (!j.host) return sites.load(j); const was = bad; if (refusedNow(j.p)) return undefined; const x = await frozen(j, true); if (x && x.refused) return undefined; if (x) { if (x.host) j.host = x.host; return j.host; } if (!referenceOf(o, j.p.slug, j.w)) { bad = was; return undefined; } return null;
  }, { beat: () => tellChecks(), done: async (x) => {
    const { p, w, host, tries } = x;
    if (x.gone) { if (sites.done(x)) bad += 1; return; }
    if (!host) { if (sites.done(x)) { bad += 1; tellChecks(`${p.slug} ${w}`, 'the live server gives another site\'s page at this width'); } asking.set(p.slug, asking.get(p.slug) - 1); if (!asking.get(p.slug)) await review(p); return; }
    if (x.own) console.log(`freeze ${p.slug} ${w}: the site's own page after ${tries.length + 1} more load(s)`); else { bad += 1; const why = `the live server answered with a page of ${host}, loaded again ${tries.length} times`; sites.record.put(p.slug, w, { url: p.url, host, tries, open: true }); tellChecks(`${p.slug} ${w}`, why); say(p, w, `NOT captured: ${why}`); }
    await taken(p);
  } });
  const back = async (p, w) => { const x = await frozen({ p, w }, true); if (x && x.gone) return 'gone'; if (x && x.refused) { bar({ p, w }); return null; } if (x) { bad += 1; wrong({ p, w }, x); } else await taken(p); return null; };
  const went = await left.again({ take: back, left: async (p, had) => { for (const w of o.widths) if (w !== had && !referenceOf(o, p.slug, w)) await back(p, w); }, beat: () => tellChecks(), ended: () => ended });
  for (const slug of went.open) bad += o.widths.filter((w) => !referenceOf(o, slug, w)).length; for (const slug of [...went.open, ...went.out.map((x) => x.slug)]) hold(slug, false); for (const x of went.out) for (const w of o.widths) tellChecks(`${x.slug} ${w}`);
  const here = jobs.length - went.out.length * o.widths.length;
  const turnedAway = []; for (const [slug, l] of barred) {
    await browseLive(o, null, async () => ({ code: 0 }), l[0].p.url); // the retry, where no load came after the refusal
    while (l.length && !ended && !ownRefusal(l[0].p)) { const x = await frozen(l[0], true); if (ended) { l.shift(); break; } if (x || !referenceOf(o, slug, l[0].w)) break; const j = l.shift(); await taken(j.p); }
    if (liveEnded(l[0]?.p.url || pages[0].url)) for (const j of l) halted(j.p, j.w); if (!l.length || ended) continue; // eslint-disable-line no-continue
    turnedAway.push(slug); bad += l.length; for (const { w } of l) tellChecks(`${slug} ${w}`, `refused by the live site (HTTP 403), which gives other pages`); hold(slug, false);
  }
  if (turnedAway.length) console.log(`NOW: ${turnedAway.length} page(s) are refused by the live site, which gives others: ${some(turnedAway, 12, ', ')}. They are not loaded again in this run, not built, not passed and not gone: close-run.mjs lists them for the owner`);
  await Promise.all(watches);
  // what the time did not suffice for on the live page, or what came after a control had left it: after all first records, one load at a time, as long as a load brings something.
  // Only the check of such a page waits for it, never that of the home page or of a page that has none open
  const due = () => (o.stage === 'prototype' || ended ? [] : order.flatMap((p) => used.map((w) => ({ p, w, dir: join(placeOf(p, w), 'actions') }))).filter(({ dir }) => { const r = actionRecord(dir); return r && missingOf(r.controls).length > 0 && !r.more?.end && (r.more?.loads || 0) < MORE_LOADS; }));
  const wait = (l) => { const now = new Set(l.filter((x) => pathOf(x.p.url) !== home).map((x) => x.p.slug)); for (const slug of waiting) if (!now.has(slug)) { waiting.delete(slug); hold(slug, false); } for (const slug of now) if (!waiting.has(slug)) { waiting.add(slug); hold(slug, true); } }; const waiting = new Set(); const extra = { loads: 0, joined: 0 };
  wait(due()); await files; // held before the files behind links are all here, which can take minutes; the loads begin after them: never two askers of the live site at once
  let more = due(); if (more.length) console.log(`NOW: freeze: every page has its record. ${more.length} of them (${some([...new Set(more.map((x) => x.p.slug))], 6, ', ')}) had no time for all their controls: the live page is loaded again for those alone, one at a time, as long as a load brings something. Go on meanwhile; only the check of these pages waits for it`); wait(more);
  for (; more.length; more = due(), wait(more)) for (const { p, w, dir } of more) {
    tellChecks(); if (halted(p, w)) { more = []; break; } const aside = join(dir, '../actions-only'); rmSync(aside, { recursive: true, force: true }); await take(p, w, aside, { missing: true }, false, join(dir, 'record.json')); if (halted(p, w)) break;
    const x = joinRecord(dir, join(aside, 'actions')); rmSync(aside, { recursive: true, force: true }); log(o, 'used the rest', { slug: p.slug, width: w, ...x }); extra.loads += 1; extra.joined += x.joined; await keepSmall(o, p.slug); console.log(`freeze ${p.slug} ${w}: used once more for what there had been no time for: ${x.why ? `not joined, ${x.why}` : `${x.joined} control(s) more`}${x.left ? `, ${x.left} still open` : ''}`);
  }
  for (const p of order) await keepSmall(o, p.slug); // also what was captured before the site refused, and a page that lacks a width
  wait([]); const still = o.stage === 'prototype' ? [] : order.flatMap((p) => used.map((w) => [`${p.slug} ${w}`, missingOf(actionRecord(join(placeOf(p, w), 'actions'))?.controls || []).length])).filter(([, n]) => n);
  tellChecks(null, null, true); console.log(`freeze: ${here - bad} of ${here} references ready (${pages.length - went.out.length} pages × ${o.widths.length} widths, ${reused} already there${later ? `, the actions of ${later} recorded now` : ''})${extra.loads ? `; ${extra.loads} more load(s) for what there had been no time for: ${extra.joined} control(s) more` : ''}${still.length ? `; ${still.reduce((n, x) => n + x[1], 0)} control(s) of the live pages still not used: ${some(still.map(([k, n]) => `${k} (${n})`), 12, ', ')}` : ''}${went.out.length ? `; ${went.out.length} page(s) gone from the live site, out of the list` : ''}${turnedAway.length ? `; refused by the live site: ${some(turnedAway, 12, ', ')}` : ''}${forms ? `; ${forms} form(s) held back` : ''}${[[SHEETS_DIR, 'sheets'], [FONTS_DIR, 'fontFiles', 'font file']].map(([dir, key, what]) => sheetsKept(dir, pages.flatMap((p) => o.widths.map((w) => ((referenceOf(o, p.slug, w) || {}).base || {})[key])), what)).join('')}`);
  for (const l of againText(readJson(againFile(), []).filter((x) => order.some((p) => p.slug === x.slug)))) console.log(l);
  return bad ? 2 : 0;
}

/**
 * In the page: what a visitor sees of it, as text. innerText is no answer: of a link that is not displayed it gives the whole text, and it reads
 * what is see-through, folded shut or beside the page. Left out here, as on the live side (content-presence): what is not displayed or hidden,
 * opacity 0, a box closed to nothing, the closed answer of a <details>, what stands beside the page where nobody can scroll to. Kept: text for screen readers, text cut by its box
 * (contentProblems tells that), open shadow roots, the choices of a list field; a field that is see-through or moved away itself (the visitor uses
 * the switch or list drawn for it), and the name of a picture that has no height yet because it has not arrived.
 * → { text, alts: names of pictures and controls, then the text of each link, button and cell, links: [{ text, href }], held: all text it has, hidden too }
 */
export function shownInPage() {
  const width = document.documentElement.clientWidth; const alts = []; const own = []; const links = []; const touching = []; const cut = (v) => /hidden|clip|scroll|auto/.test(v);
  const forReaders = (e, cs, b) => (cs.clipPath && cs.clipPath !== 'none') || (cs.clip && cs.clip !== 'auto') || (b.width <= 1 && b.height <= 1 && cut(cs.overflowX));
  // up = what holds for the element around it: { reader, scroller, shut: the closed box it stands in }
  const read = (e, up) => {
    if (/^(script|style|noscript|template|title)$/i.test(e.tagName)) return ''; const cs = getComputedStyle(e); const none = cs.display === 'contents'; const field = /^(input|select|textarea)$/.test(e.localName);
    if (cs.display === 'none' || (Number(cs.opacity) === 0 && !field) || (!none && e.checkVisibility && !e.checkVisibility())) return '';
    const b = e.getBoundingClientRect(); const reader = up.reader || (!none && forReaders(e, cs, b)); let { shut } = up;
    if (shut && (cs.position === 'fixed' || (cs.position === 'absolute' && !shut.contains(e.offsetParent)))) shut = null; // it stands outside the box that is closed
    if (!none && !field && !/^(img|video|iframe|canvas|svg|object|embed)$/.test(e.localName) && !/^inline$/.test(cs.display) && (cut(cs.overflowX) || cut(cs.overflowY)) && ((e.clientWidth || b.width) <= 2 || (e.clientHeight || b.height) <= 2)) shut = e;
    const beside = b.width > 0 && (b.right + scrollX <= 0 || b.left + scrollX >= width) && !up.scroller; const seen = cs.visibility === 'visible' && !inShutAnswer(e) && (reader || (!shut && (!beside || field)));
    const down = { reader, scroller: up.scroller || /scroll|auto/.test(cs.overflowX), shut }; let text = ''; let last = '';
    if (e.localName === 'br') return '\n'; if (e.localName === 'select') text = seen ? [...e.options].map((x) => x.text).join('\n') : '';
    else if (e.localName !== 'textarea') for (const n of e.localName === 'slot' && e.assignedNodes().length ? e.assignedNodes({ flatten: true }) : (e.shadowRoot || e).childNodes) { const t = n.nodeType === 1 ? read(n, down) : n.nodeType === 3 && seen && !(e.localName === 'details' && answerShut(e)) ? n.data : ''; if (/[\p{L}\p{N}]$/u.test(text) && /^[\p{L}\p{N}]/u.test(t)) touching.push(last, t); if (t) last = t; text += t; }
    const at = (k) => e.getAttribute(k); const names = [at('alt'), at('aria-label'), at('title'), e.localName === 'input' && /^(submit|button)$/.test(e.type) ? e.value : ''].filter(Boolean); if (seen && names.length) alts.push(names.join('\n'));
    // one by one too (`touching` as well): neighbours without a space between them read as one word ("AboutNews")
    if (text.trim() && /^(a|button|summary|label|li|th|td)$/.test(e.localName)) own.push(text);
    if (e.localName === 'a' && e.hasAttribute('href') && (seen || text.trim()) && e.getRootNode() === document) links.push(...[text, at('aria-label'), at('title'), (e.querySelector('img') || {}).alt].filter((t) => t && t.trim()).map((t) => ({ text: t, href: e.href })));
    return /^(inline|contents)/.test(cs.display) ? text : `\n${text}\n`;
  };
  const text = read(document.body, { reader: false, scroller: false, shut: null }); const held = []; const all = document.createTreeWalker(document.body, 4);
  while (all.nextNode()) if (all.currentNode.data.trim() && !/^(script|style|noscript|template)$/i.test(all.currentNode.parentElement.tagName)) held.push(all.currentNode.data);
  return { text: [text, ...alts, ...own, ...touching].join('\n'), alts: [...alts, ...own], links, held: held.join(' ') };
}

/** Load the build page once at one width: horizontal overflow and everything it shows. */
/**
 * What a page draws, as one short string, or null when that cannot be told (a canvas). Runs in the browser. Every box that is
 * drawn: its place, all its computed styles, those of ::before and ::after, its text with the place of every line, the
 * file and state of its images, the address of films and frames; the fonts that loaded; the rules computed styles do not show.
 * What draws nothing by itself is left out: an element's margins and its least and largest size (its place says them), where its words may break (the place of every
 * line says it; not in a text field and in words a style puts in, whose lines are not read), in which order the families of @font-face came (within one
 * family the order counts), and whether a font without a file is loaded where the one before it in every such text is. Two equal looks draw the same picture. The host's own name does not count.
 */
export function lookInPage(refused = []) {
  let a = 0xdeadbeef; let b = 0x41c6ce57; const names = [...getComputedStyle(document.documentElement)].filter((n) => !n.startsWith('--')); // a variable counts where a style uses it
  const plain = (t) => String(t).replaceAll(location.origin, '').replaceAll(location.host, '');
  const add = (t) => { const x = plain(t); for (let i = 0; i < x.length; i += 1) { const c = x.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } a = Math.imul(a ^ 31, 2654435761); b = Math.imul(b ^ 37, 1597334677); };
  const box = (r) => [r.x + scrollX, r.y + scrollY, r.width, r.height].map((n) => Math.round(n * 100) / 100).join(' ');
  for (const m of document.getAnimations()) { try { if (m.constructor.name === 'CSSTransition') m.finish(); else { m.pause(); m.currentTime = 0; } } /* a change of colour on its way, after a note was closed over a link: drawn as it ends */ catch { /* not ours to stop */ } }
  let canvas = false; const range = document.createRange(); const BREAKS = /^(overflow-wrap|word-break|(-webkit-)?line-break)$/; const boxed = names.filter((n) => !/^(margin-.*|(min|max)-(width|height|inline-size|block-size))$/.test(n)); const placed = boxed.filter((n) => !BREAKS.test(n)); const drawn = names.filter((n) => !BREAKS.test(n)); const texts = new Set(); // the font lists in use
  const walk = (node) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { if (n.data.trim()) { range.selectNodeContents(n); add(n.data); for (const r of range.getClientRects()) add(box(r)); } } else if (n.nodeType === 1 && !/^(script|style|link|meta|title|noscript|template)$/i.test(n.tagName)) {
        const cs = getComputedStyle(n); if (cs.display === 'none') continue;
        add(n.tagName); add(box(n.getBoundingClientRect())); add((n.localName === 'textarea' ? boxed : placed).map((k) => cs.getPropertyValue(k)).join(';')); texts.add(cs.fontFamily); if (n.scrollTop || n.scrollLeft) add(`${n.scrollTop} ${n.scrollLeft}`);
        for (const p of ['::before', '::after']) { const q = getComputedStyle(n, p); if (!/^(none|normal)$/.test(q.content)) { add(p); add((/[\p{L}\p{N}]/u.test(q.content.replace(/url\([^)]*\)/g, '')) ? names : drawn).map((k) => q.getPropertyValue(k)).join(';')); texts.add(q.fontFamily); } }
        const tag = n.localName;
        if (tag === 'canvas') canvas = true;
        if (tag === 'img') add(`${n.currentSrc || n.src} ${n.complete && n.naturalWidth > 0}`);
        if (tag === 'video') add(`${n.currentSrc || n.src} ${n.poster}`);
        if (tag === 'iframe' || tag === 'object' || tag === 'embed') add(n.src || n.data || '');
        if (tag === 'input' || tag === 'textarea' || tag === 'select') add(`${n.value} ${n.checked} ${n.placeholder}`);
        if (tag === 'svg') add(n.outerHTML); else walk(n.shadowRoot || n);
        if (n.shadowRoot) walk(n);
      }
    }
  };
  walk(document.documentElement);
  const family = (t) => t.replace(/["']/g, '').trim().toLowerCase(); const faces = new Map(); // family → its rules, in order
  const PART = /::?(?!before|after)(first-l|marker|placeholder|selection|backdrop|-webkit-|file-)/; const none = (t) => { try { return !document.querySelector(t); } catch { return false; } }; // cannot be asked: it counts
  // a rule for one page in the sheet of all: the others have nothing it is for, and draw as before. Such a name inside brackets, `:not(:placeholder-shown)`, cannot be left out: the rule counts
  const meets = (t) => { let inside = false; const bare = t.replace(/::?(?!before|after)(?:first-l|marker|placeholder|selection|backdrop|-webkit-|file-)[\w-]*/g, (m, at) => { const to = t.slice(0, at); if (to.split('(').length > to.split(')').length) inside = true; return at && /[^\s>+~,(]/.test(t[at - 1]) ? '' : '*'; }); return inside || !none(bare); };
  const rules = (list) => { for (const r of list) { if (r.constructor.name === 'CSSFontFaceRule') { const f = family(r.style.getPropertyValue('font-family')); faces.set(f, [...(faces.get(f) || []), r.cssText]); } else if (PART.test(r.selectorText || '') && meets(r.selectorText)) add(r.cssText); if (r.cssRules) rules(r.cssRules); } };
  for (const sheet of document.styleSheets) { try { rules(sheet.cssRules); } catch { add(sheet.href || ''); } }
  for (const f of [...faces.keys()].sort()) faces.get(f).forEach(add);
  const fonts = [...document.fonts]; const lists = [...texts].map((t) => t.split(',').map(family)); const noFile = (f) => (faces.get(f) || ['url(']).every((t) => !t.includes('url('));
  const stands = (f) => { const l = fonts.filter((x) => family(x.family) === f).map((x) => x.status); return !noFile(f) && l.includes('loaded') && !l.some((x) => x === 'error' || x === 'loading'); };
  const unused = new Set([...faces.keys()].filter((f) => noFile(f) && lists.filter((l) => l.includes(f)).every((l) => l.slice(0, l.indexOf(f)).some(stands))));
  add(fonts.map((x) => `${x.family} ${x.weight} ${x.style} ${x.unicodeRange} ${unused.has(family(x.family)) ? 'not drawn' : x.status}`).sort().join());
  add(refused.join()); add(`${document.documentElement.scrollWidth} ${document.documentElement.scrollHeight}`);
  return canvas ? null : `${(a >>> 0).toString(16).padStart(8, '0')}${(b >>> 0).toString(16).padStart(8, '0')}`;
}
/** What repeats every two seconds or more stands still while our page is read and used, as in its picture and on the live side (stitch-shot installTimerHold). */
const READ_HOLD_MS = 2000;
/** How long a read waits for the pictures and fonts of our page that are on their way: one that has not come moves what is below it, and the look with it. */
export const PICTURES_MS = 5000;
/** How our page is read: a record that was made another way is no record of a pass. */
const READ_WAY = `held-${READ_HOLD_MS}-seen-drawn-answers`; const readOtherwise = (r) => !!r.look && !r.look.endsWith(`-${READ_WAY}`);
/** How long a block of ours that comes late (another company's widget) is waited for before its texts count as missing: as long as for its picture. */
const ARRIVE_MS = 12000;
const REPAIRED_MS = Number(process.env.STARDUST_REPAIRED_MS) || 20000; // so long the files of a repaired home page stay as they are before that is said
/** In the page: down it once more, no faster than its actions are looked for (actions-use list), and back to the top. A widget that starts when a visitor comes to it had no script yet when the page was scrolled through first. */
const strollInPage = async (limit) => {
  const end = performance.now() + limit; const to = (y) => window.scrollTo({ top: y, behavior: 'instant' });
  for (let y = 0; y < document.documentElement.scrollHeight && y < 60000 && performance.now() < end; y += 600) { to(y); await new Promise((r) => { setTimeout(r, 130); }); }
  to(0);
};
/** The words with which a service's own script says in the console that it does not serve an address. */
const NOT_SERVED = /\b(is not|isn't|not) (yet )?(configured|allowed|authori[sz]ed|permitted|registered|enabled|whitelisted|supported)\b|\bunauthori[sz]ed\b|NotAllowed/i;
/** Does a message in the console say that another host does not serve ours? It has to come from that host's file, name our host and say it. What the browser itself says of permissions (CORS) can be our own mistake. → the words, or null. Pure. */
export function notServed(text, from, host) {
  let by = null; try { by = new URL(from).host; } catch { return null; } const t = String(text).replace(/\s+/g, ' ').trim(); return by && by !== host && t.includes(host.replace(/:\d+$/, '')) && NOT_SERVED.test(t) && !/CORS policy/i.test(t) ? t.slice(0, 200) : null;
}
/** What a page of ours asks its own host for, from its first request on: scripts and styles (`code`), fragments (`parts`), every file (`asked`), what was `refused`; the pictures and fonts that are still `coming`; and the other hosts that do not serve our address, by their answer or in their own words (`by`: host → why). */
export function watchOwn(page, url) {
  const by = new Map(); const refused = new Set(); const parts = new Set(); const code = new Set(); const asked = new Set(); const coming = new Set(); const own = new URL(url).host;
  const bad = (u, why) => { const x = new URL(u); if (x.host === own) refused.add(`${why} ${x.pathname}`); };
  const file = (u) => { const x = new URL(u); return x.host === own && /\.(m?js|css)$/.test(x.pathname) ? decodeURIComponent(x.pathname.slice(1)) : null; };
  page.on('request', (q) => { const f = file(q.url()); if (f) code.add(f); const x = new URL(q.url()); if (x.host === own && isAsked(x.pathname)) asked.add(x.pathname); if (x.host === own && x.pathname.endsWith('.plain.html')) parts.add(`content${decodeURIComponent(x.pathname).replace(/\.plain\.html$/, '.html')}`); });
  page.on('response', (r) => { if (r.status() >= 400) bad(r.url(), r.status()); const x = new URL(r.url()); if ([401, 403].includes(r.status()) && x.host !== own && !by.has(x.host) && /^(script|xhr|fetch|document)$/.test(r.request().resourceType())) by.set(x.host, `answers ${r.status()}`); });
  page.on('console', (m) => { const from = m.location().url; const says = notServed(m.text(), from, own); if (says) by.set(new URL(from).host, `says "${says}"`); }); page.on('requestfailed', (r) => bad(r.url(), 'failed'));
  // asked for by the page itself and not here yet. A lazy picture nobody has scrolled to is not asked for; those of a film's or map's frame are its own
  const mine = (q) => { try { return /^(image|font)$/.test(q.resourceType()) && q.frame() === page.mainFrame(); } catch { return false; } };
  page.on('request', (q) => { if (mine(q)) coming.add(q); }); for (const e of ['requestfinished', 'requestfailed']) page.on(e, (q) => coming.delete(q));
  return { refused, by, parts, code, asked, coming, file };
}
const comingNow = ({ coming }) => [...coming].map((q) => q.url().replace(/[?#].*/, '').slice(-80)).sort();
/** What the page says as it stands: words, links, names, what sticks out, what is cut. The same questions in a load of its own (readPage) and beside its picture (readBeside). */
async function sayPage(page, asks, { code, asked, by: others }, { res, late = [] }) {
  const said = await page.evaluate(withAnswers(shownInPage));
  const seen = await page.evaluate(() => {
    const overflow = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
    // what sticks out: boxes past the right edge that no ancestor clips, the outermost ones
    const clipped = (e) => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).overflowX !== 'visible') return true; return false; };
    const out = overflow ? [...document.body.querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > window.innerWidth + 1 && !clipped(e); }) : [];
    const wide = out.filter((e) => !out.includes(e.parentElement)).slice(0, 3).map((e) => `${e.tagName.toLowerCase()}${e.classList.length ? `.${[...e.classList].slice(0, 2).join('.')}` : ''}${e.closest('.block') && !e.matches('.block') ? ` in .${e.closest('.block').classList[0]}` : ''}`);
    return { overflow, wide };
  });
  const { inventory, smoothing } = asks || {}; if (inventory) await page.evaluate(() => { window.__sdIndex = new Map([...document.querySelectorAll('*')].map((e, i) => [e, i])); }); const { items, cuts } = inventory ? await page.evaluate(inventory) : { items: [], cuts: [] }; // each item with its number, for its exact box
  const seenItems = items.filter((i) => i.state === 'visible' && i.n >= 0); const boxes = seenItems.length ? await page.evaluate(exactInPage, seenItems.map((i) => i.n)).catch(() => null) : null; const by = (st) => items.filter((i) => i.state === st && i.text).map((i) => i.text);
  const type = smoothing ? await page.evaluate(smoothing).catch(() => null) : null; const pictures = smoothing ? await page.evaluate(picturesInPage).catch(() => null) : null; const drawings = smoothing ? await page.evaluate(drawingsInPage).catch(() => null) : null; const fields = smoothing ? await page.evaluate(fieldsInPage).catch(() => null) : null; const blocks = smoothing ? await page.evaluate(searchDataInPage).catch(() => null) : null; const marks = smoothing ? await page.evaluate(marksInPage).catch(() => null) : null; const first = smoothing ? await page.evaluate(firstInPage).catch(() => null) : null; const short = smoothing ? await page.evaluate(shortLayers).catch(() => []) : []; const heads = smoothing ? await page.evaluate(headsInPage).catch(() => null) : null; const tree = smoothing ? await page.evaluate(anchorsInPage).catch(() => null) : null;
  return { ...said, ...seen, ...(late.length ? { late } : {}), ...(type ? { smoothing: type } : {}), ...(pictures ? { pictures } : {}), ...(drawings ? { drawings } : {}), ...(fields && fields.length ? { fields } : {}), ...(blocks ? { data: kindsIn(blocks) } : {}), ...(marks != null ? { marks } : {}), ...(first ? { first } : {}), ...(short.length ? { short } : {}), ...(heads ? { heads } : {}), ...(tree ? { anchors: linksOf(tree) } : {}), ...(others.size ? { refusedBy: [...others].map(([host, why]) => ({ host, why })) } : {}), code: [...code], asked: [...asked].sort(), modified: res ? Date.parse(res.headers()['last-modified'] || '') || null : null, url: page.url(), hidden: by('hidden'), shown: by('visible'), cuts, ...(boxes ? { exact: exactOurs(seenItems, boxes) } : {}) };
}
/**
 * Reads a page of ours in the load that takes its picture (stitch-shot.mjs --read), as the live page's words were read in the load of its picture: right
 * after it, in the same state, without a scroll or a wait of its own. Called before the page is asked for → (answer) => the read, or { error }.
 */
export async function readBeside(page, url) {
  const own = watchOwn(page, url); const { asks } = await questions(); await page.addInitScript(watchSections);
  return async (res) => { try { return { ...await sayPage(page, asks, own, { res, late: comingNow(own) }), parts: [...own.parts], refused: [...own.refused].sort() }; } catch (e) { return { error: last(e.message.split('\n')[0]) }; } };
}
/** The look of that page, once nobody needs its picture any more: it moves as little as in a load of its own (readPage), so that the two can be compared. */
export const lookBeside = async (page, refused) => { await page.emulateMedia({ reducedMotion: 'reduce' }); await page.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); })); return page.evaluate(lookInPage, refused).catch(() => null); };
/** What lies over the links of the cards there (card-links.mjs), after the look. Without an answer it says so: `failed`. */
export const overBeside = (page) => page.evaluate(overLink).catch(() => ({ cards: 0, asked: 0, places: [], failed: true }));
/** What of the page moved while it came (page-jumps.mjs): last, it takes the header's style away for a moment. */
export const jumpsBeside = (page) => page.evaluate(jumpsInPage, LEAST).catch(() => null);
/** Which links and buttons of header, menu and footer the mouse does not reach there (menu-reach.mjs): after all else, it goes one screen down and back. A script that never ends once somebody scrolls would hold the page, and with it a picture that is taken already: so not longer than REACH_MS. */
const REACH_MS = 5000; export const reachBeside = (page, used) => within(askReach(page, used).catch((e) => ({ failed: last(e.message.split('\n')[0]) })), REACH_MS, { failed: `no answer within ${REACH_MS / 1000} s` }); // eslint-disable-line no-use-before-define
/** `lacks(read)` = the live texts a read does not have. Where there are some, the page is scrolled through once more and read again, whole, when it is still (untilStill, as for its picture): that read counts alone, with `arrived: { waited: s, came, left }`. */
/** `use(page, read, files)` works on after the page was read, in the same load; files() = the own scripts, styles and fragments it has loaded by then. Its answer is the read's `used`. */
export async function readPage({ newContext, newPage, goto, uncountedScript, keepIn, keptIn }, browser, url, width, asks, newer = [], limitMs = READ_LIMIT_MS, use = null, { lacks = null, tidy = null, clock = null, first = [], locale = 'en-US' } = {}) {
  const begun = Date.now(); const ctx = await newContext(browser, { viewport: { width, height: 900 }, reducedMotion: 'reduce', locale, ...clockZone(clock) }); // in the language of its picture and of the live record, not in this machine's: a page can show other boxes for another one
  try {
    const { timerHoldScript, stillScript, untilStill, watchRequests } = await import('./stitch-shot.mjs'); // here, not at the top: that file reads the command line when it is loaded first
    await ctx.addInitScript({ content: `${uncountedScript(url)}${clockScript(clock, url)}${use ? watchScript(false) : ''}${lacks ? stillScript() : ''}${timerHoldScript(READ_HOLD_MS, first)}` }); await keepIn(ctx, url);
    const page = await newPage(ctx); const net = lacks && watchRequests(page); const own = watchOwn(page, url); await page.addInitScript(watchSections); const { code, parts, coming, file } = own;
    if (newer.length) await page.route((u) => newer.includes(file(u.href)), (route) => { const f = file(route.request().url()); return route.fulfill({ path: f, contentType: f.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8' }); });
    const drawn = async () => { // → the addresses that have not come within PICTURES_MS
      const end = Date.now() + Math.min(PICTURES_MS, limitMs - (Date.now() - begun) - 5000);
      let still = 0; while (Date.now() < end) {
        // the scroll above passed before some were on the page, or too fast for them: a visitor who scrolls gets them. Not those in a closed panel. What has come is in its place after two frames; its load event, which may bring others, can run after them: so nothing may be open twice
        const open = await page.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(() => { const l = [...document.images].filter((e) => !e.complete && e.checkVisibility()); for (const e of l) if (e.loading === 'lazy') e.loading = 'eager'; r(l.length); })); }));
        still = open || coming.size ? 0 : still + 1; if (still > 1) break; await new Promise((r) => { setTimeout(r, 50); });
      }
      return comingNow(own);
    };
    const res = await goto(page, url, { waitUntil: 'load', timeout: limitMs + 5000 });
    if (res && res.status() >= 400) return { error: `build answered ${res.status()}` };
    // scroll through once so lazy sections load, then wait until the page stops changing (6 s at most)
    await page.evaluate(async () => {
      const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
      for (let y = 0; y < document.documentElement.scrollHeight && y < 60000; y += 700) { window.scrollTo({ top: y, behavior: 'instant' }); await wait(40); }
      window.scrollTo({ top: 0, behavior: 'instant' });
      const sig = () => `${document.documentElement.scrollHeight}:${document.body.innerText.length}:${document.querySelectorAll('[data-block-status="loading"],[data-section-status="loading"]').length}`;
      let prev = sig(); let still = 0;
      for (let i = 0; i < 30 && still < 4; i += 1) { await wait(200); const s = sig(); still = s === prev ? still + 1 : 0; prev = s; }
    });
    const take = async () => { const late = await drawn(); const said = await sayPage(page, asks, own, { res, late }); if (tidy) await tidy(page).catch(() => {}); tidy = null; return { ...said, look: await page.evaluate(lookInPage, [...own.refused].sort()).catch(() => null), above: await overBeside(page), jumps: await jumpsBeside(page), reach: await reachBeside(page, !!use) }; };
    let read = await take(); const lacked = lacks ? lacks(read) : [];
    if (lacked.length) {
      const room = () => limitMs - (Date.now() - begun) - 5000; await page.evaluate(strollInPage, Math.max(0, Math.min(ARRIVE_MS, room())));
      const from = Date.now(); await untilStill(page, net, { max: Math.max(0, Math.min(ARRIVE_MS, room())), timers: true });
      const waited = Math.round((Date.now() - from) / 100) / 10; read = await take(); const left = lacks(read); read.arrived = { waited, came: lacked.filter((t) => !left.includes(t)).length, left: left.length };
    }
    if (use) read = { ...read, used: await use(page, read, () => [...new Set([...code, ...parts, ...acting(filesAsked([...own.asked]))])].sort()) }; const hosts = Object.keys(keptIn(ctx)); return hosts.length ? { ...read, keptIn: hosts } : read;
  } catch (e) { return { error: last(e.message.split('\n')[0]) }; } finally { await within(ctx.close().catch(() => {}), 10000); }
}

/** What a read asks the page: its visible items (content-presence) and every text that is cut (clip-probe). From the diff scripts' functions. */
export const readScript = ({ presenceInventoryInPage, clipInventoryInPage, inPage, morePrelude, MAX_FINDINGS }) => `({ items: ${inPage(presenceInventoryInPage, {}, morePrelude())}.items, cuts: ${inPage(clipInventoryInPage, { minCut: 2, rootSel: null, maxFindings: MAX_FINDINGS }, morePrelude())}.findings.filter((f) => /^TEXT/.test(f.kind)) })`;
/** What a read of ours asks: the diff scripts' own functions, the ones the live side was asked with. */
async function questions() {
  const { diffDir } = await siblings();
  const [{ presenceInventoryInPage }, clip, { DEFAULT_PATHS, snapshot }, { smoothingInPage }] = await Promise.all([join(diffDir, 'content-presence.mjs'), join(diffDir, 'clip-probe.mjs'), join(HERE, 'foundation-freeze.mjs'), join(diffDir, 'live-snapshot-capture.mjs')].map((f) => import(pathToFileURL(f).href)));
  return { asks: { inventory: readScript({ presenceInventoryInPage, ...clip }), smoothing: smoothingInPage }, DEFAULT_PATHS, snapshot };
}
/** `job`, or `late` when it takes longer than `ms`. A page whose script never ends answers nothing, not even an error. */
const within = (job, ms, late) => { let t; return Promise.race([job, new Promise((ok) => { t = setTimeout(ok, ms, late); })]).finally(() => clearTimeout(t)); };
/** readPage with a time limit: a read that takes longer is left behind and done once more, in a browser of its own; `told(try)` for each one stopped. */
export async function readInTime(front, browser, url, width, asks, newer = [], { limitMs = READ_LIMIT_MS, told = () => {}, use = null, lacks = null, tidy = null, clock = null, first = [], locale } = {}) {
  const LATE = { late: true }; const STOPPED = { error: 'the page stopped answering' };
  for (const n of [1, 2]) {
    const own = n === 2 ? await within(front.openBrowser({ mode: 'chrome' }), limitMs, null) : null; if (n === 2 && !own) break;
    const USING = {}; let begun; const using = new Promise((ok) => { begun = ok; }); // the limit is the read's: the use of its actions has its own
    const read = readPage(front, own || browser, url, width, asks, newer, limitMs, use && ((...a) => { begun(USING); return within(use(...a), 4 * ACTION_LIMIT_MS + CHOICES_MS, STOPPED); }), { lacks, tidy, clock, first, locale }).catch((e) => ({ error: last(e.message.split('\n')[0]) }));
    const r = await within(Promise.race([read, using]), limitMs, LATE).then((x) => (x === USING ? read : x)).finally(() => { if (own) within(own.close().catch(() => {}), 5000); });
    const why = r.error || (r.used || {}).error; const gone = n === 1 && why && ((browser.isConnected && !browser.isConnected()) || lostPicture(why) === 'its browser died'); // its browser was stopped, or fell over: that says nothing about the page
    if (!r.late && !gone && (r.used !== STOPPED || n === 2)) return r;
    told(n, r.late ? `not read after ${Math.round(limitMs / 1000)} s` : gone ? 'its browser had stopped' : 'its actions were not done in time');
  }
  return { stopped: true, error: `not read: the page was not done after ${Math.round(limitMs / 1000)} s, twice (a request without an answer, or a script that never ends)` };
}

// ---- actions ---------------------------------------------------------------------------------------------
const actionRecord = (dir) => { const r = readJson(join(dir, 'record.json')); if (!r || r.version !== ACTIONS_VERSION) return null; const at = (c) => { c.dir = dir; (c.inside || []).forEach(at); }; r.controls.forEach(at); return r; };
/** What the live page's actions do: { first, second: the record of a second look }, each with the menus of the page they were used on. null = not recorded. */
function liveActions(o, slug, w) {
  const dirs = (s) => referenceDirs(o, s, w).map((d) => ({ first: actionRecord(join(d, 'actions')), second: actionRecord(join(d, 'actions-2')) })).find((x) => x.first);
  const own = dirs(slug); if (!own) return null; const owner = own.first.header.same ? (dirs(own.first.header.same) || {}).first : null;
  return { ...own, owner: owner && !owner.header.same && owner.header.key === own.first.header.key ? owner : null };
}
/** They are recorded, only by a version of these scripts whose records are not compared with this one's. */
const otherVersion = (o, slug, w) => !liveActions(o, slug, w) && referenceDirs(o, slug, w).some((d) => existsSync(join(d, 'actions', 'record.json')));
const ourActions = (o, slug, w) => join(tableDir(o, w), slug, 'actions-here');
let eyes = null; // how two pictures of an open state are compared
async function pictureEyes() {
  if (!eyes) { const [{ PNG }, pm] = await Promise.all([import('pngjs'), import('pixelmatch')]); eyes = { match: pm.default || pm, read: (side, c) => { const f = join(c.dir, c.did.picture.f); for (const again of [true, false]) try { return PNG.sync.read(readFileSync(picture(f))); } catch { if (!again || !hasPicture(f)) return null; } return null; } }; }
  return eyes;
}
/** The page whose menus stand for this header of ours, and its record: a page can have handed them on since. */
function menusOf(o, r, w) { let slug = null; let at = r; for (let i = 0; at && at.header.same && i < 5; i += 1) { slug = at.header.same; at = actionRecord(ourActions(o, slug, w)); } return { slug, record: at && !at.header.same ? at : null }; }
const whyNoActions = (o, slug, w) => `the live page's actions are ${otherVersion(o, slug, w) ? 'recorded by another version of these scripts, whose records are not compared' : 'not recorded'}: start ${FREEZE_JOB}, then check`;
/**
 * The actions of one page × width against the live page's → { key, of, used, compared, problems, notes } or { error }. `old` = the last answer: it
 * stands while both sides' records do. A header that both sides have from the same earlier page was judged there.
 */
async function judgeActions(o, slug, w, old, why = null) {
  const here = actionRecord(ourActions(o, slug, w)); if (!here) return { error: `its actions could not be used: ${why || 'no record'}` };
  const live = liveActions(o, slug, w); if (!live) return { error: whyNoActions(o, slug, w) };
  const there = here.header.same === live.first.header.same; const { slug: on, record: menus } = here.header.same && !there ? menusOf(o, here, w) : {};
  const keeper = menus && live.first.header.same ? liveActions(o, on, w) : null; const shared = !!keeper && keeper.first.header.key === live.first.header.key;
  const of = [`rules ${RULES}`, ...[here, live.first, live.second, live.owner, menus, ...(shared ? [keeper.first, keeper.second] : [])].map((r) => (r ? r.at : '-'))].join(' '); if (old && !old.error && old.of === of && old.key === here.made.key) return old;
  if (here.header.same && !there && !menus) return { error: `its menus were used on ${here.header.same}, whose record is gone: run check again` };
  // our menus were used on another page than the live ones: where that page has the same live header, its answer about the header holds here too
  let header = [];
  if (shared) { const k = `${on} ${w}`; judged.set(k, await judgeActions(o, on, w, judged.get(k))); header = headerOnce(judged.get(k).problems || [], on); }
  const without = shared || (here.header.same && there); const ours = without ? withoutHeader(here) : withHeader(here, menus); const known = (r) => (without ? withoutHeader(r) : withHeader(r, live.owner));
  const own = [live.first.url, here.url].flatMap((u) => { const { host } = new URL(u); return [host, host.replace(/^www\./, ''), `www.${host}`]; }); const moved = movedOf(o, live.first.url); const place = (href, side) => { const k = linkKey(href, side === 'live' ? live.first.url : here.url, own); return (side === 'live' && moved.get(k)) || k; };
  const how = { place, eyes: await pictureEyes(), width: w, header: here.header.same ? menus || menusOf(o, here, w).record : null, seen: ((liveSide(o, slug, w) || {}).items || []).filter((i) => i.state === 'visible').map((i) => i.text) }; const a = compareActions(known(live.first), ours, how);
  if (live.second && a.problems.length) { const all = a.problems; a.problems = bothSay(all, compareActions(live.second, ours, how).problems, live.second); a.notes.push(...livesOwn(all, a.problems)); }
  const chosen = judgeChoices(here.choices, live.first);
  return { key: here.made.key, of, used: here.used, compared: a.compared, problems: [...header, ...a.problems, ...chosen.problems], notes: [...a.notes, ...chosen.notes] };
}
const judged = new Map(); // the answers of the pages whose menus were used, in this run

const referenceDirs = (o, slug, w) => { const table = join(tableDir(o, w), slug); return [((readJson(join(table, 'origin.json')) || {}).reference || {}).dir, join(GATES, `${slug}-${w}`), table].filter(Boolean); };
/** The live page's cut texts, or null when its list was full: what is not in it is then no difference. */
const cutsOf = (clip) => { const l = (clip || {}).findings || []; return l.length >= (clip && clip.max ? clip.max : 400) ? null : l; };
/** The pictures of cards that lead nowhere on ours and somewhere on the live page (card-links.mjs). A broken record says nothing. */
const deadCards = (live, read) => { try { const own = [live.url, read.url].map((u) => new URL(u).host); const key = (h, base) => linkKey(h, base, own); return (read.short || []).length ? deadPictures(read.short, live.side(), { live: (h) => { const k = key(h, live.url); return (live.moved && live.moved.get(k)) || k; }, ours: (h) => key(h, read.url), hands: live.hands }) : []; } catch { return []; } };
let movedNow = null;
/** signsDropped of this project; the pages of the run count with a document under content/ only. And the files that came along (site-files.mjs): a link of the live page to one is the same as ours to where it is now. */
function movedOf(o, base) {
  if (!movedNow) { const rows = (readJson('content/redirects.json') || {}).data; const pages = ((readJson(o.state) || {}).pages || []).filter((p) => p && p.url).flatMap((p) => { try { const { origin } = new URL(p.url); const path = deliveredUrl(new URL(p.url).pathname); return [p.url, `${origin}${path}`].some((u) => existsSync(docFile(u))) ? [{ url: p.url, path }] : []; } catch { return []; } }); movedNow = signsDropped(Array.isArray(rows) ? rows : [], pages, base); const own = [new URL(base).host]; movedNow.files = new Set(); for (const f of (fileRecord() || {}).files || []) if (f.state === 'taken') { const k = linkKey(f.address, base, own); movedNow.files.add(k); movedNow.set(k, linkKey(f.ours, base, own)); } }
  return movedNow;
}
/** The page's frozen live side: the visible strings and the rows that vary on their own. */
export function liveSide(o, slug, w) {
  for (const d of referenceDirs(o, slug, w)) {
    const s = readJson(join(d, 'live-snapshot.json')); const base = readJson(join(d, 'baseline.json')) || {};
    const inv = s && s.probes && s.probes.contentPresence && s.probes.contentPresence.inv;
    const full = ((((s || {}).probes || {}).contentDiff || [])[0] || {}).roots || {};
    if (inv) return { dir: d, file: join(d, 'live-snapshot.json'), url: s.url, moved: movedOf(o, s.url), smoothing: s.smoothing, hands: s.hands, pictures: livePictures(s), marks: liveMarks(s), width: s.width, items: whole(pictured(inv.items, s.dom), s.dom), full: whole((full['P:body'] || {}).items || [], s.dom), cuts: cutsOf(s.probes.contentPresence.clip), variable: base.variable || [], embeds: base.embeds, films: base.films, entrances: base.entrances, follows: base.follows, moves: base.moves, empty: base.empty, height: base.height, tree: () => s.dom, fields: (l) => fieldProblems(s, l), side: () => readSide(s).els, exact: () => (s.elements ? exactOf(inv.items.filter((i) => i.state === 'visible' && i.n >= 0), s.elements) : []) };
  }
  return null;
}

/** The links without words of their own, on the live page and on ours (link-names.mjs): the addresses are the same as for the links with words. */
function bareLinks(live, read, allowed) {
  if (!live.tree || !read.anchors) return null; const own = [live.url, read.url].flatMap((u) => { try { return [new URL(u).host]; } catch { return []; } }); const key = (h, base) => linkKey(h, base, own); const but = allowed.map((x) => squash(x.text));
  const same = (l, o) => { const to = key(l, live.url); return key(o, read.url) === ((live.moved && live.moved.get(to)) || to) || (ownPart(l, live.url) && ownPart(o, read.url)); };
  const r = targetsApart(linksOf(live.tree()), read.anchors, { same, say: (h, side) => key(h, side === 'live' ? live.url : read.url) || '/' }); return { ...r, wrong: r.wrong.filter((x) => !but.includes(squash(x.text))) };
}
/** What a read of the page says besides its picture: overflow, missing text, other content differences. */
export function textRead(live, read, allowed = []) {
  const but = { variable: live.variable, allow: allowed.map((x) => x.text) }; const held = haystack(read.held || ''); const missing = missingText(live.items, read.text, but).map((m) => (held.spaced.includes(` ${words(m.text).join(' ')} `) ? { ...m, held: true } : m));
  const said = missing.map((m) => squash(m.text)); const bare = bareLinks(live, read, allowed); // a missing string is not also a changed one
  return { overflow: read.overflow, wide: read.wide, look: read.look, ...(read.late ? { late: read.late } : {}), ...(read.pictures && live.pictures ? { pictures: tooFewPixels(live.pictures, read.pictures, live.width) } : {}), ...(read.data ? { data: read.data } : {}), ...(read.first && FIRST_WIDTHS.includes(Number(live.width)) ? { first: read.first } : {}), ...(read.marks != null && (live.marks || []).length ? { mark: { live: live.marks, ours: read.marks } } : {}), ...(bare && bare.of ? { bare: { of: bare.of, alone: bare.alone } } : {}), missing, content: smoothingProblems(live.smoothing, read.smoothing).concat(live.fields ? live.fields(read.fields) : [], contentProblems(live, read, but).filter((x) => x.kind !== 'words' || !said.some((m) => squash(x.text).includes(m) || m.includes(squash(x.text)))), bare ? bare.wrong.map((x) => ({ kind: 'link', bare: true, ...x })) : []) }; // first: only six are said
}
/**
 * Was a page fixed after its last round? Only then it gets one more check: at every width that failed it draws something else now,
 * and what a read shows of the failure (text, links, overflow) is gone. The picture is judged by that check. `rows` = the failed
 * widths as recorded, `reads` = the page now. → null, or why not. Pure.
 */
export function stillFailing(rows, reads, ending = false) { // before a final check its faults are not named again: it is only asked whether it draws or does something else
  for (const [w, r] of Object.entries(rows)) {
    const read = reads[w]; if (!read || read.error) return `${w}: ${read ? read.error : 'not read'}`;
    const acts = r.actions && (r.actions.problems || []).length > 0; const moved = acts && read.actions && read.actions.key !== r.actions.key; // a script can be repaired without a pixel changing
    if (!read.look || (read.look === r.look && !moved)) return `${w}: it draws what it drew when it failed`;
    const { reasons } = ending ? { reasons: [] } : widthResult({ pass: true }, read); if (reasons.length) return `${w}: ${reasons[0]}`;
  }
  return null;
}

/** The prototype gate reads the page's archetype dir only: a reference `freeze` put in the all-pages table is copied there, so the live page is not visited twice. */
export function seedReference(slug, w, gates = GATES) {
  const to = join(gates, `${slug}-${w}`); const from = join(gates, `all-${w}`, slug);
  if (existsSync(join(to, 'baseline.json')) || !['baseline.json', 'baseline.png'].every((f) => hasPicture(join(from, f)))) return false;
  mkdirSync(to, { recursive: true });
  for (const f of ['live-snapshot.json', 'baseline.png', 'baseline.json']) if (existsSync(picture(join(from, f)))) copyFileSync(join(from, f), join(to, f));
  return true;
}
/** gate-all falls back to the crawl's screenshot (one width, another instrument) when the live capture fails: never a verdict here. */
export function notLive(origin, width, blocked = false) {
  if (!origin || !/^crawl/.test(origin.instrument || '') || (blocked && width === 1440)) return null;
  return `the live page was not captured at this width (${origin.note || 'no reason recorded'}): start ${FREEZE_JOB} again, then check`;
}

/** The parts of an aem.live address, or null. */
export function liveSite(origin) { const m = /^https:\/\/([a-z0-9-]+?)--([a-z0-9-]+?)--([a-z0-9-]+)\.aem\.live$/.exec(origin); return m && { ref: m[1], site: m[2], org: m[3], preview: origin.replace(/\.aem\.live$/, '.aem.page') }; }
/**
 * The code files a host does not serve as they are here → Map file → { why, newer }. `ask(file, preview)` says 'same', 'older'
 * or why not. aem.live hands files out of its cache for up to two hours (aem.page: one minute), and a push does not always
 * clear it: a file that is older there and right on aem.page is cleared once (`clear`), and asked again. newer = only the cache is old, the
 * platform has the file that is here. Whatever is still arriving gets `waitMs`. 'comments' = older too, but it does the same (same-code.mjs): a check names it and
 * judges, and does not wait for it.
 */
export async function lateFiles(files, { ask, clear = null, waitMs = 60000, everyMs = 5000, wait = (ms) => new Promise((r) => { setTimeout(r, ms); }) }) {
  const state = new Map(); const cleared = new Map(); let left = files; const old = (f) => /^(older|comments)$/.test(state.get(f));
  for (let spent = 0; ; spent += everyMs) {
    const now = []; await pool(left, 8, async (f) => { const a = await ask(f, false); if (a !== 'same') { state.set(f, a); now.push(f); } else state.delete(f); });
    left = now; if (!left.length || (!clear && left.every((f) => state.get(f) === 'comments'))) break;
    if (clear) await pool(left.filter((f) => old(f) && !cleared.has(f)), 4, async (f) => { if (await ask(f, true) === 'same') cleared.set(f, await clear(f)); });
    if (spent >= waitMs || (spent >= waitMs / 4 && left.every((f) => cleared.has(f) && cleared.get(f) !== 'cleared'))) break; // a refused one does not get newer by waiting
    await wait(Math.min(everyMs, waitMs || 1));
  }
  return new Map([...left].sort().map((f) => { const newer = old(f) && cleared.has(f); const comments = state.get(f) === 'comments'; return [f, { newer, ...(comments ? { comments } : {}), why: newer ? `older in the host's cache, for up to two hours (clearing it: ${cleared.get(f)})` : state.get(f) === 'older' ? 'older than the one here: pushed?' : comments ? 'differs from the one here in its comments only: pushed?' : state.get(f) }]; }));
}
/** lateFiles for a real host, with the project's own token where there is one. `ctx.request` is a browser context's, or its like. */
export async function lateCode(ctx, origin, waitMs = Number(process.env.STARDUST_SERVED_WAIT_MS ?? 60000)) {
  const files = ['blocks', 'styles', 'scripts'].filter(existsSync).flatMap((d) => readdirSync(d, { recursive: true }).filter((f) => /\.(m?js|css)$/.test(f)).map((f) => join(d, f)));
  const live = liveSite(origin); let auth = null;
  const ask = async (f, preview) => { const r = await ctx.request.get(`${preview ? live.preview : origin}/${f}`, { timeout: 20000 }).catch(() => null); if (!r) return 'does not answer'; keepPoints(pointIn(r.headers?.())); if (!r.ok()) return `answers ${r.status()}`; const b = await r.body().catch(() => null); const here = readFileSync(f); return b && b.equals(here) ? 'same' : b && sameButComments(b, here, f) ? 'comments' : 'older'; };
  const clear = live && (async (f) => {
    if (auth === null) { try { const lib = ['../../stardust/scripts/lib/da-token.mjs', '../stardust/lib/da-token.mjs'].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u)); const T = await import(lib.href); const token = T.readDaToken(T.daTokenSource()); auth = token ? { authorization: `Bearer ${token}` } : {}; } catch { auth = {}; } }
    const r = await ctx.request.post(`https://admin.hlx.page/cache/${live.org}/${live.site}/${live.ref}/${f}`, { timeout: 20000, headers: auth }).catch(() => null);
    return !r ? 'no answer' : r.ok() ? 'cleared' : `refused, ${r.status()}`;
  });
  return lateFiles(files, { ask, clear, waitMs });
}
/** The document a delivered address is made from. */
export const docFile = (url) => { // the slash decides first where both forms are there
  const path = decodeURIComponent(new URL(url).pathname); const files = contentCandidates(path); const [leaf] = files; if (path.endsWith('/')) files.reverse();
  return join('content', findFile('content', files) || leaf);
};
/** What a page is made of, as one sum: `entries` (gate-all inputEntries) and the files its loads asked for (asked.mjs), as they are now or, with `then`, as they were when it was judged. */
const madeSum = (gateAll, entries, widths, then = false) => gateAll.digest([...new Set([...Object.entries(entries).map((x) => JSON.stringify(x)), ...Object.values(widths || {}).flatMap((r) => Object.entries(r.asked || {})).map(([f, was]) => JSON.stringify([`file ${f}`, then ? noted(was) : sumOf(f)]))])].sort());
/** Is the recorded pass of this page × width for the code, content and host of now? → { same } or what is needed to move the record, null without a pass. */
function recordOf(o, { p, w, prev, now, build, gateAll, doc }) { // doc: the page's own document. The delivery records copy it, and a copy is no change
  const isInput = (k) => k === 'page content' || k === 'shared code' || k.startsWith('block ');
  const r = ((prev || {}).widths || {})[w]; const file = join(tableDir(o, w), p.slug, 'pixel.json'); const px = readJson(file); const d = px && px.capturesDropped;
  if (!r || !(r.pass || r.owed) || !d || !d.key || d.at !== r.measuredAt || d.key.build !== prev.build || readOtherwise(r)) return null;
  const key = { ...Object.fromEntries(Object.entries(d.key).filter(([k]) => !isInput(k))), build, ...now };
  const kept = gateAll.digest(Object.entries(key).sort()) === gateAll.digest(Object.entries(d.key).sort());
  return { same: kept && !changedFiles(r.asked).length, kept, p, w, file, px, key, build, look: r.look, rewritten: r.doc && doc ? r.doc !== doc : d.key['page content'] !== now['page content'] };
}
/**
 * The pages that are not, now, what their pass was given for: their document, the shared code or one of their blocks changed since. No
 * browser: whether such a change touches a page is what a check finds out. `rows` = page records or rows of summary.json. The key of a pass is read
 * without the parts the delivery records add by themselves: the copy of the document and the blocks they list. → [slug]
 */
export const changedSince = (rows, opts) => [...changesOf(rows, opts).keys()];
/** The same with what changed: Map slug → ['block carousel', 'shared code'], [] = its document, or nobody can tell. */
export function changesOf(rows, { gateAll, coverage = null, stage = 'published' }) {
  const all = gateAll.localInputs({ stage, coverage }); const own = gateAll.localInputs({ stage });
  const by = (x) => {
    const build = x.build || x.liveUrl; const p = { slug: x.slug, liveUrl: build }; const [a, b] = [all(p), own(p)]; const f = build && docFile(build); if (!f || !existsSync(f) || a.unresolved.length || b.unresolved.length) return [];
    const doc = gateAll.digest(readFileSync(f, 'utf8')); const [now, needed] = [a, b].map((i) => { const { 'page content': _, ...code } = gateAll.inputEntries(i); return code; });
    const parts = new Set(); let other = false; for (const [w, r] of Object.entries(x.widths || {})) {
      const d = (readJson(join(tableDir({ stage }, w), x.slug, 'pixel.json')) || {}).capturesDropped; if (r.doc !== doc || !d || !d.key || d.at !== r.measuredAt || readOtherwise(r)) { other = true; continue; } // eslint-disable-line no-continue
      const was = Object.entries(d.key).filter(([k]) => k === 'shared code' || k.startsWith('block ')); was.forEach(([k, v]) => { if (now[k] !== v) parts.add(k); }); Object.keys(needed).forEach((k) => { if (!(k in d.key)) parts.add(k); }); changedFiles(r.asked).forEach((k) => parts.add(`file ${k}`));
    }
    return other || parts.size ? [...parts].sort() : null;
  };
  return new Map(rows.map((x) => [x.slug, by(x)]).filter(([, l]) => l));
}
/** Said when a check of some pages starts: which passed pages a changed block reaches as well. → lines, one for each block. Pure. */
export function reachedLines(changes) {
  const by = new Map(); for (const [slug, l] of changes) for (const k of l) if (/^(block|file) /.test(k)) by.set(k, [...(by.get(k) || []), slug]);
  return [...by].map(([k, slugs]) => `${k} changed after ${slugs.length} other page(s) with it had passed: ${some(slugs)}. This check does not look at them.${k.startsWith('block ') ? ' If the change is for one page only, tie it to that page (a class of its section or block)' : ''}`);
}
/**
 * A page that passed is due again when its content, its code or its host changed. Most such changes do not touch it. It is loaded
 * at every width: where it draws exactly what it drew when it passed (lookInPage), its picture stands and only its record is moved
 * to the new code; the text, links and overflow of this load are judged as always. Anything else is photographed.
 * → the loads that stand, by `<slug> <width>`.
 */
async function standing(o, { due, late, front, load }) {
  const reads = new Map(); if (!due.length) return reads;
  await browse(o, null, async () => {
    const browser = await front.openBrowser({ mode: 'chrome' });
    try {
      await pool(due, 3, async (d) => {
        const files = late.get(new URL(d.build).origin) || new Map(); const newer = [...files].filter(([, x]) => x.newer).map(([f]) => f);
        const read = await load(browser, d.p.slug, d.build, d.w, newer); if (read.error || !read.look || read.look !== d.look || read.code.some((f) => files.has(f) && !newer.includes(f))) return;
        const doc = docFile(d.build);
        if (d.rewritten && read.modified && existsSync(doc) && read.modified + 2000 < statSync(doc).mtimeMs) return; // the host still has the document from before the change
        writeJson(d.file, { ...d.px, capturesDropped: { ...d.px.capturesDropped, edsUrl: d.build, key: d.key } }); reads.set(`${d.p.slug} ${d.w}`, read);
      });
    } finally { await browser.close().catch(() => {}); }
  });
  console.log(`${reads.size} of ${due.length} page × width draw exactly what passed, though code, content or host changed: their pictures stand`);
  return reads;
}
/**
 * The pages a check takes. The named ones; else every delivered one and, where the build host is given, every other page of the
 * list whose document is in content/ (a run that has not recorded its delivery yet would check nothing). `has(url)` = is its
 * document here. → { pages, unrecorded: [slug], left: [{ slug, why }], none: why nothing is left to check, or null }. Pure.
 */
export function pagesToCheck(o, { state, coverage, gateAll, has, protoExists = () => false }) {
  const pick = (only) => gateAll.selectPages({ state, coverage: o.stage === 'prototype' ? null : coverage, stage: o.stage, protoBase: o.protoBase, edsHost: o.edsHost, only, protoExists, served: gateAll.servedIn?.() });
  const first = pick(o.only); const taken = new Set(first.pages.map((p) => p.slug)); const left = [...first.skipped]; const pages = [...first.pages]; let unrecorded = [];
  const rows = [...((state || {}).pages || []), ...((Array.isArray(coverage) ? coverage : (coverage || {}).pages) || [])].filter((p) => p && p.slug && !p.duplicateOf);
  const known = [...new Set(rows.map((p) => p.slug))];
  if (o.only) left.push(...gateAll.unselected(o.only, first.pages, first.skipped).map((slug) => ({ slug, why: known.includes(slug) ? (o.stage === 'prototype' ? 'has no prototype' : 'is not recorded as delivered, and no --eds-host says where it is') : `is not in ${o.state}` })));
  else if (o.stage !== 'prototype' && o.edsHost) {
    const rest = known.filter((slug) => !taken.has(slug) && !left.some((x) => x.slug === slug)); const more = rest.length ? pick(rest).pages.filter((p) => !taken.has(p.slug)) : [];
    const here = more.filter((p) => has(p.liveUrl)); pages.push(...here); unrecorded = here.map((p) => p.slug);
    const urls = new Set(((state || {}).pages || []).filter((p) => p && p.url).map((p) => p.slug));
    left.push(...rest.filter((slug) => !unrecorded.includes(slug)).map((slug) => ({ slug, why: urls.has(slug) ? 'no document in content/ yet' : `no url in ${o.state}` })));
  }
  let none = null;
  if (!pages.length) none = !known.length ? `${o.state} lists no pages: write it first ({ "pages": [{ "slug", "url" }] })`
    : o.only ? left.map((x) => `${x.slug} ${x.why}`).join('; ')
      : o.stage === 'prototype' ? `none of the ${known.length} page(s) has a prototype (stardust/prototypes/<slug>-proposed.html)`
        : o.edsHost ? `none of the ${known.length} page(s) of ${o.state} has its document in content/ yet` : `none of the ${known.length} page(s) of ${o.state} is recorded as delivered: say where they are with --eds-host <preview host>`;
  return { pages, unrecorded, left, none };
}
const some = (l) => `${l.slice(0, 8).join(', ')}${l.length > 8 ? ` and ${l.length - 8} more` : ''}`;
/**
 * What a page waits for. `known` = its recorded result stands; `never` = not judged yet; `fixed` = its last measured result is a failure and
 * its content or code changed since; `routine` = all others: it passed and something changed, it failed and nothing changed, it could not be measured. Pure.
 */
export function waitsFor(prev, { fresh, inputs }) {
  const ws = Object.values((prev || {}).widths || {}); if (!fresh) return 'known'; if (!ws.length) return 'never';
  return ws.some((r) => !r.pass && !r.owed && r.pct != null) && !(prev.inputs && prev.inputs === inputs) ? 'fixed' : 'routine';
}
/**
 * The page that gets each type its first result, so that no type waits for the second rounds of another. pages = [{ slug, type, asked, built, live,
 * measured, tried, busy }]: asked = chosen by this check, built = its document is here, live = its live pictures are, tried = it has a result, if only
 * an error, busy = another check judges it now. → { first: [slug], wait: [{ type, why }] }: what is not built or not captured yet holds nothing up. Pure.
 */
export function firstOfTypes(pages) {
  const types = new Map(); for (const p of pages) { if (!types.has(p.type)) types.set(p.type, []); types.get(p.type).push(p); }
  const first = []; const wait = [];
  for (const [type, l] of types) {
    if (l.some((p) => p.measured || p.busy)) continue;
    const ready = l.filter((p) => p.built && p.live).sort((a, b) => !!a.tried - !!b.tried || !!b.asked - !!a.asked);
    if (ready.length) first.push(ready[0].slug); else wait.push({ type, why: l.some((p) => p.built) ? 'no live pictures yet' : 'not built yet' });
  }
  return { first, wait };
}
/**
 * The order of a check: a home page never judged or repaired, the first page of every type without a result (`opens`, firstOfTypes), a home page that
 * passed, then in turn a fixed page and one never judged, so that neither waits for all of the others, then the pages in their third round or later (`late`):
 * by then every page had its first, and a fault that pages of a type share was fixed once before the others were judged. Then the routine ones, judged
 * longest ago first. A home page keeps its place in every round; one that failed and did not change has no right of way. rows = [{ slug, home, kind, failed, at, opens, late }] → slugs. Pure.
 */
export function judgeOrder(rows) {
  const place = (x) => (x.kind === 'known' ? 'known' : x.home && ['never', 'fixed'].includes(x.kind) ? 'start' : x.opens ? 'opens' : x.home && !(x.kind === 'routine' && x.failed) ? 'home' : x.late ? 'late' : x.kind);
  const all = rows.map((x, i) => ({ ...x, i, place: place(x) })); const of = (k) => all.filter((x) => x.place === k); const old = (k) => of(k).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.i - b.i));
  const fixed = old('fixed'); const never = old('never'); const turns = []; while (fixed.length || never.length) turns.push(...fixed.splice(0, 1), ...never.splice(0, 1));
  return [...old('known'), ...of('start'), ...of('opens'), ...of('home'), ...turns, ...old('late'), ...old('routine')].map((x) => x.slug);
}
const homeOf = (state) => homePath(state, pathOf);
const pathOf = (u) => { try { return new URL(u).pathname.replace(/\/(index(\.html?)?)?$/, '') || '/'; } catch { return null; } };
/** When each step of a command ended, for whoever asks later where the time went: check/log.jsonl. */
function log(o, step, more = {}) { try { mkdirSync(outDir(o), { recursive: true }); appendFileSync(join(outDir(o), 'log.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), pid: process.pid, cmd: o.cmd, step, ...more })}\n`); } catch { /* the check goes on */ } }
const logStep = log; // for a function with a `log` of its own
const readRecords = (o) => { const dir = join(outDir(o), 'pages'); return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => readJson(join(dir, f))).filter(Boolean) : []; };
const pagesOf = (o, gateAll) => pagesToCheck(o, { state: readJson(o.state), coverage: readJson(o.coverage), gateAll, has: (url) => existsSync(docFile(url)), protoExists: existsSync });
/** Every page of the list: slug → type. */
function listed(o) {
  const state = readJson(o.state) || {}; const coverage = readJson(o.coverage) || {}; const types = new Map();
  for (const p of [...(state.pages || []), ...((Array.isArray(coverage) ? coverage : coverage.pages) || [])]) if (p && p.slug && !p.duplicateOf && !types.get(p.slug)) types.set(p.slug, p.type || p.templateId || '');
  return types;
}
/** The pages without a result: `open` = those of a type without one, for firstOfTypes; `rest` = the others, never judged, asked for by `all`. `more` = also those this check was not asked for, where they have an address and a document. */
function rosterOf(o, { gateAll, chosen, more, all, pageFile }) {
  const rows = [...listed(o)].map(([slug, type]) => {
    const x = readJson(pageFile(slug)) || {}; const ws = Object.values(x.widths || {}); const asked = chosen.has(slug);
    return { slug, type, asked, tried: ws.length > 0, measured: ws.some((r) => r.pass || r.pct != null || r.fails > 0), busy: !asked && judgedNow(x) };
  });
  const done = new Set(rows.filter((p) => p.measured || p.busy).map((p) => p.type)); const left = rows.filter((p) => !done.has(p.type) || (all && !p.asked && !p.tried && !p.busy)); const ask = more ? left.filter((p) => !p.asked).map((p) => p.slug) : [];
  const here = new Set(ask.length ? pagesOf({ ...o, only: ask }, gateAll).pages.filter((p) => existsSync(docFile(p.liveUrl))).map((p) => p.slug) : []);
  const known = left.map((p) => { const built = p.asked || here.has(p.slug); return { ...p, built, live: built && !notFrozen(o, p.slug) }; });
  return { open: known.filter((p) => !done.has(p.type)), rest: known.filter((p) => done.has(p.type)) };
}
/**
 * One check at a time: they share three browsers and the page records, and two beside each other took ten minutes for a page each. A second one waits its
 * turn and reads what is published only then. The home page alone does not wait, and has its place beside the others.
 */
async function check(o) {
  const state = readJson(o.state) || {}; const site = homeOf(state); const pages = (state.pages || []).filter((p) => p && o.only && o.only.includes(p.slug));
  if (o.stage === 'prototype' || (pages.length && pages.every((p) => pathOf(p.url) === site))) return checkNow(o);
  const say = setTimeout(() => { log(o, 'waits for a check'); console.log(`NOW: another check is running. This one starts by itself when that one has ended${o.only ? '' : ', with every page published by then'}: build on, start no other`); }, 1500);
  return withBrowser(() => { clearTimeout(say); return checkNow(o); }, { slots: 1, dir: `${QUEUE}-check` });
}
/** The pages whose check was stopped, their process gone: nobody's from now on. Said in one line, with the command where this check does not take them. */
function releaseStopped(o, out, { spent, chosen }) {
  const rows = []; for (const f of readdirSync(join(out, 'pages')).filter((x) => x.endsWith('.json'))) {
    const x = readJson(join(out, 'pages', f)); if (!x || !x.pending || !x.by || judgedNow(x)) continue; // eslint-disable-line no-continue
    const { record, given } = released(x); writeJson(join(out, 'pages', f), record); const slug = x.slug || f.slice(0, -5); rows.push({ name: slug, given, taken: chosen.has(slug) && (!spent(record) || (o.again && !record.again)), left: leftOf(record, ROUNDS) }); log(o, 'released', { slug, by: x.by, given });
  }
  const more = rows.filter((r) => !r.taken && ['rounds', 'again'].includes(r.left)); const args = process.argv.slice(2).filter((a, i, l) => a !== '--again' && a !== '--only' && l[i - 1] !== '--only');
  const line = releasedLine(rows, more.length ? command(relative(process.cwd(), HERE), 'again', [...args, ...(more.some((r) => r.left === 'again') ? ['--again'] : [])]) : null); if (line) console.log(line);
}
async function checkNow(o) {
  const fitted = o.stage === 'prototype' ? [] : fittedFiles();
  if (fitted.length) throw new Error(`style rules for one checked width: visitors have every width. Remove them, then check again (is the live page itself different there? list it for the owner):\n  ${fitted.join('\n  ')}`);
  const out = outDir(o); mkdirSync(join(out, 'pages'), { recursive: true });
  const gateAll = await import(pathToFileURL(join(HERE, 'gate-all.mjs')).href);
  const sel = pagesOf(o, gateAll); if (sel.none) throw new Error(`nothing to check: ${sel.none}${/no --eds-host says/.test(sel.none) ? hostHint(readRecords(o), process.argv.slice(2), relative(process.cwd(), HERE)) : ''}`);
  if (sel.unrecorded.length) console.log(`${sel.unrecorded.length} of ${sel.pages.length} page(s) are not recorded as delivered and are checked too, their documents are here: ${some(sel.unrecorded)}`);
  if (sel.left.length) console.log(`not checked: ${[...new Set(sel.left.map((x) => x.why))].map((why) => `${some(sel.left.filter((x) => x.why === why).map((x) => x.slug))} (${why})`).join('; ')}`);
  const chosen = new Map(sel.pages.map((p) => [p.slug, p]));
  /** The code a host does not serve as it is here. What differs in its comments only is named and judged all the same. */
  const askCode = async (ctx, origin) => {
    const all = await lateCode(ctx, origin); const but = [...all].filter(([, x]) => x.comments); if (!but.length) return all; const push = but.some(([, x]) => !x.newer); // newer: pushed, only the host's cache is old
    console.log(`${origin}: ${but.length} code file(s) differ from those here in comments only: ${some(but.map(([f]) => f))}. Judged all the same${push ? '; push them' : ''}`); log(o, 'late comments', { host: origin, files: but.map(([f]) => f) }); return new Map([...all].filter(([, x]) => !x.comments));
  };
  const buildOf = (p) => (o.edsHost ? p.liveUrl.replace(/^https?:\/\/[^/]+/, /^https?:/.test(o.edsHost) ? o.edsHost.replace(/\/$/, '') : `https://${o.edsHost.replace(/\/$/, '')}`) : p.liveUrl);
  // a page that failed too often waits, so that the others go on; `--again` gives it one last round. Not before they are done: code they share still
  // changes. Only the home page, which carries most of that code, gets it as soon as it was changed
  const site = homeOf(readJson(o.state)); const isHome = (p) => pathOf(buildOf(p)) === '/' || pathOf(p.url) === site; const madeOf = new Map();
  const spent = (p) => !!p && Object.values(p.widths || {}).some((r) => (r.fails || 0) >= ROUNDS); const inWork = []; releaseStopped(o, out, { spent, chosen }); const refused = refusedPages(readJson('stardust/qa/dynamics-report.json'));
  if (o.stage !== 'prototype' && [...chosen.keys()].some((slug) => spent(readJson(join(out, 'pages', `${slug}.json`))))) {
    const local = gateAll.localInputs({ stage: o.stage, coverage: readJson(o.coverage) });
    for (const p of pagesOf({ ...o, only: null }, gateAll).pages) {
      const record = readJson(join(out, 'pages', `${p.slug}.json`)); const made = local(p); const inputs = made.unresolved.length || !made.content ? null : madeSum(gateAll, gateAll.inputEntries(made), (record || {}).widths); madeOf.set(p.slug, inputs);
      const why = stillInWork({ record, inputs, ready: existsSync(docFile(buildOf(p))) && !notFrozen(o, p.slug), busy: judgedNow(record), refused: refused.has(pathOf(buildOf(p))) }); if (why) inWork.push(`${p.slug} (${why})`);
    }
  }
  for (const p of chosen.values()) if (o.stage !== 'prototype' && isHome(p)) { // its faults were told before the last looks at the live page: that round counts, whatever became of them
    const f = join(out, 'pages', `${p.slug}.json`); const x = readJson(f); if (!x || !Object.values(x.widths || {}).some((r) => r.said)) continue;
    writeJson(f, { ...x, widths: Object.fromEntries(Object.entries(x.widths).map(([w, r]) => [w, r.said ? counted(r) : r])) }); console.log(`${p.slug}: its faults were told by the check before: that round counts as failed`); log(o, 'round counted', { slug: p.slug });
  }
  const aside = []; for (const slug of chosen.keys()) {
    const f = join(out, 'pages', `${slug}.json`); const p = readJson(f); if (!spent(p)) continue; const home = inWork.length > 0 && isHome(chosen.get(slug)); const changed = !!madeOf.get(slug) && madeOf.get(slug) !== p.inputs;
    if (o.again && !p.again && (!inWork.length || (home && changed))) writeJson(f, { ...p, again: true, widths: Object.fromEntries(Object.entries(p.widths).map(([w, r]) => [w, r.fails ? { ...r, fails: ROUNDS - 1 } : r])) }); else aside.push({ slug, last: !!p.again, late: !!p.late, final: !!p.final, changed, page: chosen.get(slug), widths: p.widths, ...(o.again && !p.again && home ? { why: `${madeOf.get(slug) ? 'is not changed since it failed: repair its cause first' : 'waits for the others: what it is made of (its document, blocks/) cannot be read here, so nobody knows whether it was changed'}, its --again is not used up` } : {}), ...(p.again && !p.late && !p.early && home ? { early: true, ...(changed ? {} : { why: madeOf.get(slug) ? 'is not changed since it failed: repair its cause first' : 'waits for the others: what it is made of (its document, blocks/) cannot be read here, so nobody knows whether it was changed' }) } : {}) });
  }
  for (const a of aside) chosen.delete(a.slug);
  if (!o.again) { const l = asideLine({ rows: aside.map((a) => ({ ...a, home: isHome(a.page) })), inWork, args: process.argv.slice(2), dir: relative(process.cwd(), HERE), pid: process.pid }); if (l) { console.log(l); log(o, 'repaired but aside', { pages: aside.filter((a) => a.changed && !a.last).map((a) => a.slug) }); } }
  // a page whose live side is not here yet is neither passed nor failed: capturing it is the freeze's work
  const left = []; for (const slug of chosen.keys()) { if (o.stage === 'prototype') for (const w of o.widths) seedReference(slug, w); const why = notFrozen(o, slug); if (why) left.push({ slug, why }); }
  for (const x of left) chosen.delete(x.slug);
  if (left.length) { console.log(`left out, neither passed nor failed: ${[...new Set(left.map((x) => x.why))].map((why) => `${some(left.filter((x) => x.why === why).map((x) => x.slug))} (${why})`).join('; ')}`); log(o, 'left out', { pages: left }); }
  const pageFile = (slug) => join(out, 'pages', `${slug}.json`);
  const front = await frontDoor();
  const { asks, DEFAULT_PATHS, snapshot } = await questions();
  // the look names pictures, icons, fonts and data files: what is in them counts too
  const named = gateAll.digest(Object.entries(snapshot('.', [...DEFAULT_PATHS, 'blocks/', 'icons/'])).filter(([f]) => !/\.(m?js|css|html)$/.test(f)));
  const fullLook = (look) => (look ? `${look}-${named}-${READ_WAY}` : null);
  const tagged = new Map(); const tags = (slug, r) => { if (r && r.keptIn) tagged.set(slug, [...new Set([...(tagged.get(slug) || []), ...r.keptIn])]); }; // page → the measuring services it asked for
  const took = []; const unread = new Map(); // a page that was stopped twice is not tried a third time by the same check
  const lacksOf = (slug, w) => { const live = liveSide(o, slug, w); const but = readJson(join(out, 'text-allow.json'), {})[slug]; return live && ((read) => { const t = textRead(live, read, but); return [...t.missing, ...t.content.filter((x) => /^(words|link|alt)$/.test(x.kind))].map((x) => `${x.kind} ${x.text}`); }); };
  /** Closes on our page what was closed on the live one (closedNotes), after its words are read: its picture is taken without it, its look is that picture's, and its actions are used without it. */
  const tidyOf = (slug, w) => {
    // what the freeze was given and this check was not is taken from there, as the pictures do: else the cookie question lies over every control of ours
    const base = referenceOf(o, slug, w)?.base || {}; const given = (k) => { const i = o.pass.indexOf(k); return i < 0 ? null : o.pass[i + 1]; };
    const how = gateAll.inheritedOpts({ consent: given('--consent'), dismiss: given('--dismiss'), noDismiss: o.pass.includes('--no-dismiss') }, base.flags); if (how.noDismiss) return null; const notes = base.closedNotes || null;
    return (page) => front.dismissOverlays(page, { extra: [how.consent, how.dismiss].filter(Boolean).flatMap(list), notes, lateWindowMs: notes?.length ? front.NOTE_MS : 0, settleMs: 100, saveState: false });
  };
  const load = async (browser, slug, url, w, newer, use = null) => { // at the hour of its live picture (capture-clock.mjs)
    const k = `${url} ${w}`; if (unread.has(k)) return unread.get(k); const from = Date.now();
    const r = await readInTime(front, browser, url, w, asks, newer, { clock: (referenceOf(o, slug, w)?.base || {}).clock || null, locale: languageOf(o, slug, w), first: turnsAt(o, slug, w).map((t) => t.every), lacks: lacksOf(slug, w), tidy: tidyOf(slug, w), use: use && ((page, read, files) => use(page, read, files, fullLook(read.look))), told: (n, why) => { log(o, 'read stopped', { url, width: w, try: n, why }); console.log(`${url} at ${w} px: ${why}, ${n === 1 ? 'once more' : 'given up'}`); } });
    // a control that leaves our page by a script and was not pressed, for another one had left it before: each in a load of its own, for nobody may say what it does without having pressed it
    for (let next = use && use.next(); next; next = use.next()) { const x = await readInTime(front, browser, url, w, asks, newer, { clock: (referenceOf(o, slug, w)?.base || {}).clock || null, locale: languageOf(o, slug, w), tidy: tidyOf(slug, w), use: next }); if (x.stopped) break; } if (use) use.end();
    if (r.stopped) unread.set(k, r); else took.push({ s: Math.round((Date.now() - from) / 100) / 10, url, width: w });
    if (r.arrived) log(o, 'read again', { slug, width: w, ...r.arrived }); tags(slug, r);
    return { ...r, look: fullLook(r.look) };
  };
  /** Where the live page changes between several designs, does ours? Our page is left alone in one load at each such width, side by side; what is not so is a reason (`designs`). */
  const watchOurs = async (slug, build, seen) => {
    const { open } = severalDesigns(o, slug); const { newPage, goto } = front; const due = Object.keys(open).filter((w) => seen[w] && seen[w].read && !seen[w].read.error && !(seen[w].reused && seen[w].read.designs)); if (!due.length) return;
    const { PNG } = await import('pngjs'); const pics = new Map(); const designsOf = (p) => { if (!pics.has(p.key)) pics.set(p.key, (p.seen.shots || []).map((f) => PNG.sync.read(readFileSync(picture(join(dirname(seenFile(outDir(o), slug)), f)))))); return pics.get(p.key); };
    const say = (w, said) => { seen[w].read.designs = stillReasons(open[w], said); }; const known = (w) => open[w].filter((p) => p.seen && !p.seen.lost); const go = due.filter((w) => known(w).length); for (const w of due) if (!go.includes(w)) say(w, []); if (!go.length) return;
    await browse(o, { step: 'watch ours', slug, widths: go.map(Number) }, async () => {
      const b = await front.openBrowser({ mode: 'chrome' });
      try {
        await Promise.all(go.map(async (w) => {
          const page = await newPage(b, { viewport: { width: Number(w), height: 900 }, locale: languageOf(o, slug, Number(w)) });
          try { await front.uncounted(page.context(), build); await openToWatch(page, async () => { const r = await goto(page, build, { waitUntil: 'load', timeout: 60000 }); if (r && r.status() >= 400) throw new Error(`build answered ${r.status()}`); }, tidyOf(slug, Number(w))); say(w, await watchOurPlaces(page, known(w), (p) => { const there = (open[p.seen.width] || []).find((x) => x.key === p.key); return judgeOurs(p.seen, p.seen.width === Number(w) ? designsOf(p) : [], there ? (there.box[2] * there.box[3]) / (p.box[2] * p.box[3]) : 1); })); } catch (e) { seen[w].read.designs = [`a place with several designs could not be watched on ours: ${last(e.message.split('\n')[0])}`]; } finally { await page.close().catch(() => {}); }
        }));
      } finally { await b.close().catch(() => {}); }
    });
  };
  /** What lies over the link of a card and leads nowhere (card-links.mjs): one of each kind is pressed on ours, where most of them are, in a load of its own. A press that does nothing is a fault at every width where the kind is (`dead`). */
  const pressCards = async (slug, build, seen) => {
    const { newPage, goto } = front; const reads = Object.fromEntries(Object.entries(seen).filter(([, x]) => x && x.read && !x.read.error && !x.reused && x.read.above).map(([w, x]) => [w, x.read])); const open = () => overKinds(reads).filter((k) => !k.said);
    if (open().length) await browse(o, { step: 'press cards', slug, kinds: open().length }, async () => {
      const b = await front.openBrowser({ mode: 'chrome' });
      try {
        for (let left = Object.keys(reads).length; left; left -= 1) { const n = (x) => open().filter((k) => k.widths.includes(x)).length; const best = Object.keys(reads).filter((x) => !reads[x].above.pressed).sort((x, y) => n(y) - n(x))[0]; if (!best || !n(best)) break; // at most one load a width, mostly one in all
          const page = await newPage(b, { viewport: { width: Number(best), height: 900 }, locale: languageOf(o, slug, Number(best)) }); reads[best].above.pressed = true;
          try { await front.uncounted(page.context(), build); await openToWatch(page, async () => { const r = await goto(page, build, { waitUntil: 'load', timeout: 60000 }); if (r && r.status() >= 400) throw new Error(`build answered ${r.status()}`); }, tidyOf(slug, Number(best))); const said = await pressKinds(page, open().map((k) => k.key)); for (const r of Object.values(reads)) for (const [key, what] of said) for (const p of kindsPlaces(r.above, key)) p.said = what; } catch (e) { log(o, 'press cards', { slug, width: Number(best), error: last(e.message.split('\n')[0]) }); } finally { await page.close().catch(() => {}); }
        }
      } finally { await b.close().catch(() => {}); }
    });
    for (const [w, lines] of Object.entries(overFaults(reads))) reads[w].dead = lines;
  };
  /** What of our header, menu and footer the mouse does not reach, held against the saved page of the source where something is covered (menu-reach.mjs): a fault at its width. */
  const savedSays = new Map(); const menuReach = async (slug, seen) => {
    const l = Object.entries(seen).filter(([, x]) => x && x.read && !x.read.error && !x.reused && x.read.reach).map(([w, { read }]) => ({ w: Number(w), read, reach: read.reach, live: liveSide(o, slug, w) })).filter((x) => x.live); const key = (x) => `${slug} ${x.w}`;
    for (const { read, reach } of l.filter((x) => x.reach.failed)) read.notes = [...(read.notes || []), `header, menu and footer: whether the mouse reaches them was not asked: ${reach.failed}`]; const asked = l.filter((x) => !x.reach.failed);
    const ask = asked.filter((x) => !savedSays.has(key(x)) && toAsk(x.reach, x.live).length); const saved = ask.length ? savedPage(slug) : null;
    if (saved) await browse(o, { step: 'menu on the saved page', slug, widths: ask.map((x) => x.w) }, async () => {
      const b = await front.openBrowser({ mode: 'chrome' });
      try { await Promise.all(ask.map(async (x) => { savedSays.set(key(x), await savedReach(front, b, { ...saved, url: x.live.url, width: x.w }).catch((e) => { log(o, 'menu on the saved page', { slug, width: x.w, error: last(e.message.split('\n')[0]) }); return null; })); })); } finally { await b.close().catch(() => {}); }
    });
    for (const x of asked) { const { faults, notes } = unreached(x.reach, x.live, savedSays.get(key(x)) || null); if (faults.length) x.read.unreached = faults; if (notes.length) x.read.notes = [...(x.read.notes || []), ...notes]; }
  };
  /** Where the live page keeps several designs in one place and our code reads the hour: ours once at every hour of a day (day-designs.mjs), at the widest width up to 1440. A line, no fault. */
  const days = new Map(); const allDay = async (slug, build, seen, got) => {
    if (o.stage === 'prototype') return; const w = o.widths.filter((x) => x <= 1440).sort((a, b) => b - a)[0]; const { read, reused } = seen[w] || {}; if (!read || read.error || reused) return; if (days.has(slug)) { read.day = days.get(slug); return; }
    const code = readsHour([...((got[w] || {}).code || [])].filter((f) => existsSync(f)).map((file) => ({ file, text: readFileSync(file, 'utf8') }))); if (!code.length) return; const { dir, base } = referenceOf(o, slug, w) || {}; const places = placesOf(dir && readJson(join(dir, 'live-snapshot.json'))); if (!places.length) return;
    await browse(o, { step: 'every hour', slug, width: w }, async () => {
      const b = await front.openBrowser({ mode: 'chrome' });
      try {
        const { newPage, goto } = front; const open = async (clock) => { const page = await newPage(b, { viewport: { width: w, height: 900 }, locale: languageOf(o, slug, w), ...clockZone(clock) }); try { await front.uncounted(page.context(), build); await page.context().addInitScript({ content: clockScript(clock, build) }); await goto(page, build, { waitUntil: 'load', timeout: 30000 }); return page; } catch (e) { await page.context().close().catch(() => {}); throw e; } };
        read.day = dayLines(await lookAllDay(open, places, code.map((c) => c.block).filter(Boolean), (base || {}).clock, () => tellChecks()), places, code); days.set(slug, read.day);
      } catch (e) { read.notes = [...(read.notes || []), `ours could not be looked at at every hour: ${last(e.message.split('\n')[0])}`]; } finally { await b.close().catch(() => {}); }
    });
  };
  /** Where our code asks for today: ours a day and three weeks after its picture, at the widest width up to 1440 (day-later.mjs). A list is said once in a check, or for each page that shows it. */
  const daysAsked = new Map(); const listsSaid = new Set(); const daysOn = async (slug, build, seen, got) => {
    if (o.stage === 'prototype') return; const w = o.widths.filter((x) => x <= 1440).sort((a, b) => b - a)[0]; const { read, reused } = seen[w] || {}; if (!read || read.error || reused) return; const put = (r) => { if (r.lapsed.length) read.lapsed = r.lapsed; if (r.ends.length) { const { unseen, problems } = judgedUnseen(r.ends, { slug, width: w, answers: answersNow(), now: stateOf({ doc: docPath(chosen.get(slug)), live: (referenceOf(o, slug, w)?.base || {}).capturedAt }) }); read.unseen = [...(read.unseen || []), ...unseen]; read.content = [...(read.content || []), ...problems]; read.unseenAt ||= { doc: docPath(chosen.get(slug)), dir: liveSide(o, slug, w).dir }; } if (r.lines.length) read.later = r.lines; if (r.notes.length) read.notes = [...(read.notes || []), ...r.notes]; };
    if (daysAsked.has(slug)) { put(daysAsked.get(slug)); return; } if (!readsToday([...((got[w] || {}).code || [])].filter((f) => existsSync(f)).map((file) => ({ file, text: readFileSync(file, 'utf8') }))).length) return; const { base } = referenceOf(o, slug, w) || {};
    await browse(o, { step: 'later days', slug, width: w }, async () => {
      const b = await front.openBrowser({ mode: 'chrome' }); let r;
      try {
        const { newPage, goto } = front; const open = async (clock, watch) => { const page = await newPage(b, { viewport: { width: w, height: 900 }, locale: languageOf(o, slug, w), ...clockZone(clock) }); try { await front.uncounted(page.context(), build); await page.context().addInitScript({ content: clockScript(clock, build) }); watch(page); const a = await goto(page, build, { waitUntil: 'load', timeout: 30000 }); if (a && a.status() >= 400) throw new Error(`our page answered ${a.status()}`); return page; } catch (e) { await page.context().close().catch(() => {}); throw e; } };
        const x = await lookLater(open, (base || {}).clock, () => tellChecks()); r = { lapsed: x.faults, ends: x.ends, lines: [...x.repairs, ...x.lists.filter((l) => l.shown || !listsSaid.has(l.file)).map((l) => l.line)], notes: x.unasked || [] }; for (const l of x.lists) listsSaid.add(l.file);
      } catch (e) { r = { lapsed: [], ends: [], lines: [], notes: [`ours was not asked for a later day: ${last(e.message.split('\n')[0])}`] }; } finally { await b.close().catch(() => {}); }
      daysAsked.set(slug, r); put(r);
    });
  };
  // the actions of a page are used again when what they are made of changed: its document, the fragments, scripts and styles it loads, the host
  const sum = (f) => gateAll.fileDigest(f) || 'not here'; const made = (build, doc, files) => ({ build, doc, files: Object.fromEntries(files.map((f) => [f, sum(f)])), key: gateAll.digest([ACTIONS_VERSION, build, doc, files.map((f) => [f, sum(f)])]) });
  const docPath = (p) => (o.stage === 'prototype' ? `stardust/prototypes/${p.slug}-proposed.html` : docFile(buildOf(p)));
  /** The links of this page to a file of the customer on the old site, from its document; those of menu and footer count for the home page. → a line or null */
  const filesLeft = (p) => {
    const record = o.stage === 'prototype' ? null : recordOrNone((((readJson(o.state) || {}).site || {}).originUrl) || p.url); if (!record) return null; const texts = [docPath(p), ...(isHome(p) ? [join('content', 'nav.html'), join('content', 'footer.html')] : [])].filter((f) => existsSync(f)); const l = texts.flatMap((f) => leftFiles(readFileSync(f, 'utf8'), record));
    return l.length ? leftLine([...new Map(l.map((x) => [x.address, x])).values()]) : null;
  };
  const docOf = (build) => { const f = o.stage === 'prototype' ? null : docFile(build); return f && existsSync(f) ? gateAll.digest(readFileSync(f, 'utf8')) : null; };
  const wants = (w) => o.stage !== 'prototype' && ACTION_WIDTHS.includes(Number(w)); const menus = new Map(); const used = new Map(); let actsKept = 0; // used = what the use of `<slug> <width>` in this check came to: { ok } or { error }
  /** The home page failed and this check goes on: once its files are others than then, and stay as they are for a while, that is said. A repair waited five minutes for the end of the check that named it. */
  const onceRepaired = (slug, page) => {
    const digest = () => { try { const x = gateAll.localInputs({ stage: o.stage, coverage: readJson(o.coverage) })(chosen.get(slug)); return x.unresolved.length || !x.content ? null : madeSum(gateAll, gateAll.inputEntries(x), page.widths); } catch { return null; } };
    const was = page.inputs || digest(); let last1 = was; let since = Date.now(); if (!was) return;
    const t = setInterval(() => {
      const x = readJson(pageFile(slug)) || {}; if (pages.length >= chosen.size || x.at !== page.at || x.pending) { clearInterval(t); return; } // this check has ended with it, or another one has begun
      const now = digest(); if (now !== last1) { last1 = now; since = Date.now(); } if (!now || now === was || Date.now() - since < REPAIRED_MS) return; clearInterval(t);
      const fails = Math.max(...Object.values(page.widths).map((r) => r.fails || 0)); log(o, 'home repaired', { slug }); console.log(repairedLine({ slug, fails, again: !!page.again, args: process.argv.slice(2), dir: relative(process.cwd(), HERE) }));
    }, Math.min(REPAIRED_MS, 5000)); t.unref();
  };
  /**
   * Must the actions of this page × width be used again? 'still' = no: all they are made of is what it was. 'owed' = only shared styles (styles/)
   * changed since a use without a fault: the last check repeats it. 'now' = all else: its document, a fragment, a script, a block's own style, the
   * host, a fault, time that ran out here only, no record. 'none' = the live page's are not recorded: nothing to compare with.
   */
  const actsDue = async (slug, w, build, doc) => {
    if (!wants(w)) return 'still'; if (!liveActions(o, slug, w)) return 'none'; const r = actionRecord(ourActions(o, slug, w)); if (!r || !doc || !r.made || r.made.build !== build || r.made.doc !== doc || (r.late && !(liveActions(o, slug, w) || {}).first?.late)) return 'now';
    const menu = r.header.same ? menusOf(o, r, w).record : null; if (r.header.same && !(menu && menu.made)) return 'now'; // the menus it shares count too, as far as both load the same files
    const changed = [...Object.entries(r.made.files), ...Object.entries(menu ? menu.made.files : {}).filter(([f]) => f in r.made.files)].filter(([f, d]) => sum(f) !== d).map(([f]) => f);
    if (!changed.length) return 'still'; if (!changed.every((f) => f.startsWith('styles/'))) return 'now';
    const rows = (readJson(pageFile(slug)) || {}).widths || {}; if (Object.values(rows).some((r) => !r.pass && !r.owed)) return 'now'; // a page that is just repaired passes at once, not when the others are done
    const a = await judgeActions(o, slug, w, (rows[w] || {}).actions); return a.error || a.problems.length ? 'now' : 'owed';
  };
  if (o.widths.some(wants)) for (const f of readdirSync(join(out, 'pages')).filter((x) => x.endsWith('.json'))) { // headers whose menus were used on a page that did not change
    const p = readJson(join(out, 'pages', f)); const build = p && (chosen.has(p.slug) ? buildOf(chosen.get(p.slug)) : p.build);
    if (build) for (const w of o.widths.filter(wants)) { const r = actionRecord(ourActions(o, p.slug, w)); if (r && !r.header.same && await actsDue(p.slug, w, build, docOf(build)) === 'still') menus.set(`${w} ${r.header.key}`, { slug: p.slug, ready: Promise.resolve() }); }
  }
  /** Its filters, day choices and tabs, each in a fresh load of ours: does one of their choices ever leave something? Into its record; the data is the same at every width. */
  const choicesOf = async (p, slug, w, record) => {
    const { goto, keepIn, newContext, newPage, uncountedScript } = front; const { url } = record; const go = (page, to) => goto(page, to, { waitUntil: 'load' });
    const open = async () => { const ctx = await newContext(p.context().browser(), { viewport: { width: w, height: 900 }, reducedMotion: 'reduce', locale: languageOf(o, slug, w) }); await ctx.addInitScript({ content: uncountedScript(url) }); await keepIn(ctx, url); const page = await newPage(ctx); await go(page, url); return page; };
    const look = async () => { if (p.url() === url) return worthALoad(p, record); const page = await open(); try { return await worthALoad(page, record); } finally { await page.context().close().catch(() => {}); } }; // a control has left the page by a script: what stands there now is another one
    record.choices = await look().then((where) => tryChoices(open, where, { go })).catch((e) => ({ groups: [], tabs: [], error: last(e.message.split('\n')[0]) }));
    if (record.choices.groups.length || record.choices.tabs.length || record.choices.error) { writeFileSync(join(ourActions(o, slug, w), 'record.json'), `${JSON.stringify(record)}\n`); log(o, 'choices', { slug, width: w, groups: record.choices.groups.length, tried: record.choices.groups.reduce((n, g) => n + g.tried, 0), took: Math.round((record.choices.ms || 0) / 100) / 10, ...(record.choices.error ? { error: record.choices.error } : {}) }); }
  };
  /** What a read of this page × width does after it was read: use its actions. next() = the same for one that is still owed (useOwed), in a load of its own, or null; end() = after the last of them. */
  const use = (slug, w) => {
    const build = buildOf(chosen.get(slug) || (aside.find((a) => a.slug === slug) || {}).page); const doc = docOf(build); const key = `${slug} ${w}`; let owed = []; let how = {}; let finish = null;
    const first = async (p, read, files) => {
      const from = Date.now(); let mine = null; let done; owed = []; const live = liveActions(o, slug, w); // ours tries as many controls as the live page's record did, in at most twice the time: where that one used the menus as well, it had twice the time
      const earlier = (key) => { const k = `${w} ${key}`; const h = menus.get(k); if (h && h.slug !== slug) return h.slug; mine = k; menus.set(k, { slug, ready: within(new Promise((ok) => { done = ok; }), 4 * ACTION_LIMIT_MS + 40000 + (live?.first.more?.ms || 0)) }); return null; };
      try {
        await p.evaluate(() => document.getAnimations().forEach((m) => { try { if (Number.isFinite(m.effect.getComputedTiming().endTime)) m.finish(); else m.play(); } catch { /* not ours to move */ } })); // lookInPage stopped them
        how = { width: w, tries: live ? live.first.tries : 0, extraMs: ACTION_LIMIT_MS + (live?.first.more?.ms || 0), ours: (chosen.get(slug) || (aside.find((a) => a.slug === slug) || {}).page || {}).url || null, held: new Set(live ? [...heldOf(live.first), ...heldOf(live.owner)] : []), barredThere: new Set(live ? [...barredOf(live.first), ...barredOf(live.owner)] : []), live: live && live.first.controls.some((c) => c.unused === UNUSED.kind) ? live.first.controls : [], apart: live ? apartOf(live.first) : [] };
        // which controls leave the live page by a script, and not where to: what ours does is seen on ours, never taken from there
        const leavers = live ? [...new Set([live.first, live.owner].flatMap((x) => (x && (x.leavers ? x.leavers.map((l) => l.way) : x.left ? [x.left.after] : [])) || []))].map((way) => ({ way })) : [];
        const r = await recordActions(p, ourActions(o, slug, w), { ...how, earlier, leavers, more: () => ({ made: made(build, doc, files()) }) });
        owed = (r.owed || []).slice(0, OWED_LOADS); if (done && !owed.length) { done(); done = null; } // who waits for the menus has them
        if (w === ACTION_WIDTHS[0]) await choicesOf(p, slug, w, r);
        used.set(key, { ok: true }); log(o, 'actions', { slug, width: w, uses: r.used, controls: r.controls.length, took: Math.round((Date.now() - from) / 100) / 10, ...(r.header.same ? { header: r.header.same } : {}), ...(r.late ? { notUsed: r.late } : {}), ...(r.forms.length ? { forms: r.forms } : {}) });
      } catch (e) { if (mine) menus.delete(mine); rmSync(ourActions(o, slug, w), { recursive: true, force: true }); const error = last(e.message.split('\n')[0]); if (!(lostUse(error) && (used.get(key) || {}).error)) used.set(key, { error }); } finally { finish = () => { finish = null; if (done) done(); ended(slug, w); }; if (!owed.length) finish(); }
      return used.get(key);
    };
    const next = () => { const one = owed.shift(); return one ? async (p) => { const r = await useOwed(p, ourActions(o, slug, w), one, how); log(o, 'actions', { slug, width: w, owed: one.way, left: (r.owed || []).length }); return { ok: true }; } : null; };
    return Object.assign(first, { next, end: () => finish && finish() });
  };
  // the menus of a header are used on the page that has it first on the live site: the others wait for it before they take a browser
  const waits = new Map(); const ended = (slug, w) => { const x = waits.get(`${slug} ${w}`); if (x) x.done(); };
  // (unless it is judged after them: then the first of them uses the menus)
  const turn = new Map(); const menusFirst = async (slug, w) => { const live = liveActions(o, slug, w); const at = live && live.first.header.same; const x = at && !(turn.get(at) > turn.get(slug)) && waits.get(`${at} ${w}`); if (x) await x.ready; };
  /**
   * The first page with a menu that no check has used yet uses it in its first check, as the home page does, also where its picture fails: on a site with two headers
   * what is wrong with the second one was known an hour later than it could have been. The home page's own is taken as used. → true for one page of a menu (menuOf) and width.
   */
  const menuSeen = new Map(); const firstWithMenu = (slug, w) => {
    if (!wants(w)) return false; const of = (s) => { const l = liveActions(o, s, w); return l ? menuOf(l.first.header.same ? l.owner : l.first) : ''; }; const it = of(slug); if (!it) return false;
    if (!menuSeen.has(w)) menuSeen.set(w, new Set(readdirSync(join(out, 'pages')).filter((f) => f.endsWith('.json')).filter((f) => (((readJson(join(out, 'pages', f)) || {}).widths || {})[w] || {}).actions).map((f) => of(f.slice(0, -5))).concat([...chosen.values()].filter(isHome).map((p) => p.slug === slug ? '' : of(p.slug)))));
    if (menuSeen.get(w).has(it)) return false; menuSeen.get(w).add(it); return true;
  };
  /** The answer about the actions of a page × width that were used with the code of now. A use that failed has none: an older record is no answer. */
  const actionsOf = async (slug, w, old) => { const u = used.get(`${slug} ${w}`); if (u && u.error) { const lost = lostUse(u.error); return { error: `its actions could not be used: ${u.error}`, ...(lost ? { lost } : {}) }; } await Promise.all([...menus.values()].map((m) => m.ready)); return judgeActions(o, slug, w, old); };
  const lane = lanes(o.browsers);
  /** Uses the actions of a page at these widths in a load of their own: its picture and text are judged already. */
  const actNow = (slug, ws) => lane(() => browse(o, null, async () => {
    const build = buildOf(chosen.get(slug)); const files = late.get(new URL(build).origin) || new Map(); const newer = [...files].filter(([, x]) => x.newer).map(([f]) => f); const b = await front.openBrowser({ mode: 'chrome' });
    try {
      await pool(ws, 2, async (w) => {
        const read = await load(b, slug, build, w, newer, use(slug, w)); const old = (read.code || []).filter((f) => files.has(f) && !newer.includes(f)); const bad = old.length ? lateReason(old, files) : read.error || (read.used || { error: 'no answer' }).error;
        if (bad) { used.set(`${slug} ${w}`, { error: bad }); rmSync(ourActions(o, slug, w), { recursive: true, force: true }); } ended(slug, w);
      });
    } finally { await b.close().catch(() => {}); }
  }), true);

  // a page that was fixed after its last round gets one more check, once. The home page gets one at once, too, while others are in work (`early`): it
  // carries most of the shared code. If that one fails, its last one is kept like any other's
  const late = new Map(); const over = aside.filter((a) => a.last && !a.late && (inWork.length ? a.early && !a.why : true));
  // and a page that was changed after all of these gets a final one, with all the others like it, when nothing else is open: whatever it draws, its faults are not told again
  const ends = finalChecks({ aside, inWork, whole: !o.only, others: o.stage === 'prototype' ? [] : [...listed(o).keys()].map((slug) => { const record = readJson(join(out, 'pages', `${slug}.json`)); return { slug, record, refused: !!record && !!record.build && refused.has(pathOf(record.build)) }; }) }); over.push(...ends.now);
  if (over.length) {
    await browse(o, null, async () => {
      const b = await front.openBrowser({ mode: 'chrome' }); const allow = readJson(join(out, 'text-allow.json'), {});
      try {
        if (o.stage !== 'prototype') { const { newContext } = front; const ctx = await newContext(b, {}); for (const origin of new Set(over.map((a) => new URL(buildOf(a.page)).origin))) late.set(origin, await askCode(ctx, origin)); await ctx.close().catch(() => {}); }
        await pool(over, 3, async (a) => {
          const build = buildOf(a.page); const files = late.get(new URL(build).origin) || new Map(); const ending = ends.now.includes(a); const failed = Object.fromEntries(Object.entries(a.widths).filter(([, r]) => !r.pass && !r.owed)); const reads = {};
          for (const w of Object.keys(failed)) {
            const acts = (failed[w].actions || {}).problems; const state = acts && acts.length && wants(w) && liveActions(o, a.slug, Number(w)) ? await actsDue(a.slug, Number(w), build, docOf(build)) : null; // used only where they are what failed
            const live = liveSide(o, a.slug, w); const read = live ? await load(b, a.slug, build, Number(w), [], state && state !== 'still' ? use(a.slug, Number(w)) : null) : { error: 'no live snapshot' };
            reads[w] = read.error ? read : (read.code || []).some((f) => files.has(f)) ? { error: 'the host does not serve the code that is here yet' } : { ...textRead(live, read, allow[a.slug]), ...(state ? { actions: await actionsOf(a.slug, Number(w), null) } : {}) };
            a.why = stillFailing({ [w]: failed[w] }, reads, ending); if (a.why && ending) a.why += ': its final check is not used up'; if (a.why) return;
          }
        });
      } finally { await b.close().catch(() => {}); }
    });
    for (const a of over.filter((x) => !x.why)) {
      const f = pageFile(a.slug); const p = readJson(f); const kind = ends.now.includes(a) ? 'final' : a.early ? 'early' : 'late'; writeJson(f, { ...p, [kind]: true, widths: Object.fromEntries(Object.entries(p.widths).map(([w, r]) => [w, r.fails ? { ...r, fails: ROUNDS - 1 } : r])) });
      chosen.set(a.slug, a.page); aside.splice(aside.indexOf(a), 1); console.log(`${a.slug}: ${kind === 'final' ? 'changed after its last check: this is its final one' : `fixed after its last round, checked once more${kind === 'early' ? ' at once, beside the others: this once only. Its last check is kept until no other page is in work' : ''}`}`); log(o, `fixed ${kind}`, { slug: a.slug });
    }
  }
  const closed = () => nothingLeft([...listed(o).keys()].map((slug) => readJson(pageFile(slug)))); const sayClosed = () => { const l = o.stage !== 'prototype' && closed(); if (l) console.log(`${closedText(l, l.filter((slug) => !(readJson(pageFile(slug)) || {}).final))}${o.only ? '. Changed something since the last check of all pages? Then that one once more, without --only' : ''}`); };
  const say1 = (l, t) => { if (l.length) console.log(`${t}: ${l.map((a) => a.slug).join(', ')}`); };
  say1(aside.filter((a) => !a.last), `set aside after ${ROUNDS} failed rounds, not measured (rebuild what causes it, then --again, once: the home page at once, any other when the others pass)`); say1(aside.filter((a) => a.last && (a.late || !inWork.length)), 'failed after its last round, not measured: list it first in the report');
  say1(aside.filter((a) => a.early), 'one more check at once, beside the others, when its cause is repaired');
  const keep = inWork.length ? aside.filter((a) => (a.last ? !a.late && !a.early : o.again && !a.why)) : []; say1(keep, 'keeps its last check until no other page is in work, because they share code'); if (keep.length) { console.log(`  in work: ${some(inWork)}. Check ${o.only ? 'without --only' : 'again'} when they pass${o.again ? ', with --again' : ''}`); log(o, 'last checks kept', { pages: keep.map((a) => a.slug), for: inWork }); }
  if (ends.kept.length) console.log(`changed after ${ends.kept.length > 1 ? 'their' : 'its'} last check: ${some(ends.kept)}. One final check comes ${o.only ? 'with the check of all pages, without --only' : `when nothing else is open. Open: ${some(ends.open)}`}`);
  for (const a of aside) if (a.why) console.log(`  ${a.slug} ${a.why}`);
  if (!chosen.size) { if (left.length) console.log('nothing to check yet'); sayClosed(); return 2; }
  log(o, 'pages', { pages: chosen.size, aside: aside.length, left: left.length });
  if (o.only && o.stage !== 'prototype') { // told now, not only at the end: a change for one page reaches the others with that block
    const passed = pagesOf({ ...o, only: null }, gateAll).pages.filter((p) => !chosen.has(p.slug)).map((p) => readJson(pageFile(p.slug))).filter((x) => x && Object.values(x.widths || {}).some((r) => r.pass || r.owed));
    reachedLines(changesOf(passed, { gateAll, coverage: readJson(o.coverage) })).forEach((l) => console.log(l));
  }
  // the home page is judged once more: nobody has to wait for that while a page type has no page yet. Not at its first check, until then nothing else is built
  const documents = () => pagesOf({ ...o, only: null }, gateAll).pages.filter((p) => existsSync(docFile(buildOf(p)))).map((p) => p.slug);
  const judged = (slug) => Object.values((readJson(pageFile(slug)) || {}).widths || {}).some((r) => r.pass || r.pct != null);
  const again = o.stage !== 'prototype' && [...chosen.values()].some((p) => isHome(p) && judged(p.slug));
  const meanwhile = again ? nextType((readJson(o.state) || {}).pages, documents()) : null; if (meanwhile) { console.log(meanwhileLine(meanwhile)); log(o, 'meanwhile', meanwhile); }
  // a page of every type is judged now, or was: what no check sees is compared by hand while this one runs. Said once: found later, it makes every page due again
  const typed = (readJson(o.state) || {}).pages || []; const byHand = o.stage !== 'prototype' && typed.length > 0 && !wasSaid() && !nextType(typed, documents().filter((s) => chosen.has(s) || judged(s)));
  if (byHand) { console.log(byHandLine); log(o, 'by hand'); } if (o.stage !== 'prototype') checkStarts(byHand); // what is compared from now on is compared on this code

  // 1. what is known already: a recorded pass for exactly this content, code and host is reused, one for others may stand
  const inputs = gateAll.localInputs({ stage: o.stage, coverage: readJson(o.coverage) }); const same = new Set(); const due = []; const fresh = new Set(); const sums = new Map(); const entriesOf = new Map(); const began = Date.now(); const redraw = [];
  const docs = new Map(); const acts = new Map();
  /** These are used now: the pages with the same header can wait for this one. */
  const expect = (slug, w) => { let done; acts.set(`${slug} ${w}`, 'now'); waits.set(`${slug} ${w}`, { ready: new Promise((ok) => { done = ok; }), done }); };
  const stale = async (p) => {
    const doc = docOf(buildOf(p)); docs.set(p.slug, doc); const prev = readJson(pageFile(p.slug)); const local = inputs(p); const now = local.unresolved.length || !local.content ? null : gateAll.inputEntries(local); if (now) { entriesOf.set(p.slug, now); sums.set(p.slug, madeSum(gateAll, now, (prev || {}).widths)); }
    const away = awayOf(p.slug); for (const w of o.widths) {
      if (away.has(w)) { acts.set(`${p.slug} ${w}`, 'none'); if (!((prev || { widths: {} }).widths[w] || {}).away) fresh.add(p.slug); continue; }
      const rec = now && recordOf(o, { p, w, prev, now, build: buildOf(p), gateAll, doc });
      let state = await actsDue(p.slug, w, buildOf(p), doc); if (state === 'owed' && !now) state = 'now'; acts.set(`${p.slug} ${w}`, state); if (state === 'now') { fresh.add(p.slug); expect(p.slug, w); }
      if (rec && rec.same) same.add(`${p.slug} ${w}`); else { if (rec && rec.kept) redraw.push({ key: `${p.slug} ${w}`, file: rec.file }); fresh.add(p.slug); if (rec && rec.look && o.stage !== 'prototype') due.push(rec); }
    }
  };
  for (const p of chosen.values()) await stale(p);
  // the home page alone, beside a check that still works: that one judges the others, nobody comes along
  const beside = !!o.only && o.stage !== 'prototype' && [...chosen.values()].every(isHome) && readdirSync(join(out, 'pages')).filter((f) => f.endsWith('.json')).map((f) => readJson(join(out, 'pages', f))).some(judgedNow);
  const waiting = (slug) => { const x = readJson(pageFile(slug)) || {}; const kind = waitsFor(x, { fresh: fresh.has(slug), inputs: sums.get(slug) }); return { x, kind, late: kind === 'fixed' && roundsOf(x) >= 2 }; };
  // no second round before every type had its first, no third one before every page had: with --only those pages come along
  const asked = [...chosen.keys()].map(waiting); const second = !!o.only && asked.some((x) => ['fixed', 'routine'].includes(x.kind)); const third = !!o.only && asked.some((x) => x.late);
  const roster = o.stage === 'prototype' ? { open: [], rest: [] } : rosterOf(o, { gateAll, chosen, more: second, all: third, pageFile }); const first = firstOfTypes(roster.open); const opens = second && !beside ? first.first.filter((slug) => !chosen.has(slug)) : [];
  const never = third && !beside ? [...roster.open.filter((p) => !p.asked && !p.tried && !p.busy && !opens.includes(p.slug)), ...roster.rest] : []; const ready = freezeOrder(never.filter((p) => p.built && p.live)).map((p) => p.slug); const along = [...opens, ...ready.slice(0, ALONG_MAX)];
  for (const p of along.length ? pagesOf({ ...o, only: along }, gateAll).pages : []) { chosen.set(p.slug, p); await stale(p); }
  if (along.length) log(o, 'taken along', { pages: along });
  if (never.length) console.log(`never judged${ready.length ? `, taken along before the third rounds: ${some(ready.slice(0, ALONG_MAX))}${ready.length > ALONG_MAX ? ` (${ready.length - ALONG_MAX} more with the next check)` : ''}` : ''}${ready.length < never.length ? `${ready.length ? ';' : ','} ${never.length - ready.length} not built or without live pictures yet` : ''}`);
  if (second && (opens.length || first.wait.length)) console.log(`no page of these types was judged yet${opens.length ? `, taken along before the second rounds: ${some(opens)}` : ''}${first.wait.length ? `${opens.length ? '; not' : ', and none can be'} judged now: ${some(first.wait.map((x) => `${x.type || 'without a type'} (${x.why})`))}` : ''}`);
  // from here until it is judged, a page passes nowhere
  for (const slug of fresh) writeJson(pageFile(slug), { slug, template: chosen.get(slug).template || null, url: chosen.get(slug).url, build: buildOf(chosen.get(slug)), widths: {}, ...readJson(pageFile(slug)), pending: String(o.widths[0]), ...me(), before: undefined, why: undefined });
  const delivered = o.only ? null : new Set([...chosen.keys(), ...aside.map((a) => a.slug)]); let written = 0; let judgedSome = false;
  /** The whole table, from the per-page files (a concurrent --only run's pages included). */
  let unfinished = `NOT FINISHED: this check still runs (process ${process.pid})`;
  const features = { broken: [], repairs: [], origin: new URL(buildOf([...chosen.values()][0])).origin }; const readFeatures = async () => { if (o.stage === 'prototype') return; features.broken = await brokenFeatures(features.origin); features.repairs = await featureRepairs(); }; await readFeatures();
  const older = new Set(); // pages that passed and that a check of all pages would judge again
  const fromWhere = (rows) => (o.stage === 'prototype' ? '' : placesLine(rows.flatMap((r) => o.widths.map((w) => (referenceOf(o, r.slug, w)?.base || {}).servedFrom)), pointsHere()));
  const summarize = () => {
    const all = readdirSync(join(out, 'pages')).filter((f) => f.endsWith('.json')).map((f) => readJson(join(out, 'pages', f))).filter(Boolean); if (o.stage !== 'prototype' && judgedSome) verdicts(all.map((p) => ({ slug: p.slug, pending: !!p.pending, pass: pageRow(p).pass })), new Set(((readJson(o.state) || {}).pages || []).filter((p) => p && p.url && p.slug && !p.duplicateOf).map((p) => p.slug)), undefined, sizeOf(o));
    const rows = all.filter((p) => (!delivered || delivered.has(p.slug)) && !left.some((x) => x.slug === p.slug)).map((p) => ({ ...pageRow(p), ...(older.has(p.slug) ? { older: true } : {}) })).sort((a, b) => a.slug.localeCompare(b.slug));
    const n = (f) => rows.filter(f).length; written = Date.now(); const busy = readdirSync(join(out, 'pages')).filter((f) => f.endsWith('.json')).some((f) => judgedNow(readJson(join(out, 'pages', f))));
    const summary = { _provenance: { writtenBy: 'check-once.mjs', writtenAt: new Date().toISOString(), stage: o.stage, widths: o.widths, threshold: o.threshold }, totals: { pages: rows.length, pass: n((r) => r.pass), owed: n((r) => r.owed), left: left.length, flagged: n((r) => !r.pass && !r.owed && !r.error), error: n((r) => !r.pass && r.error) }, ...(left.length ? { left } : {}), ...(o.stage !== 'prototype' && existsSync(againFile()) ? { again: readJson(againFile(), []) } : {}), ...(unfinished || busy ? { state: unfinished || 'NOT FINISHED: another check still runs' } : {}), ...(fromWhere(rows) ? { fromWhere: fromWhere(rows) } : {}), ...(features.broken.length ? { features: features.broken } : {}), ...(features.repairs.length ? { featureRepairs: features.repairs } : {}), ...(o.stage !== 'prototype' && closed() ? { closed: closed(), finalLeft: closed().filter((slug) => !(readJson(pageFile(slug)) || {}).final) } : {}), rows };
    writeJson(join(out, 'summary.json'), summary); writeFileSync(join(out, 'summary.md'), formatSummary(summary)); trimRows(GATES);
  };
  summarize(); const pages = []; judgedSome = true;
  stopped = () => { unfinished = 'NOT FINISHED: this check was stopped'; summarize(); console.log(`check: stopped with ${pages.length} of ${chosen.size} page(s) judged. Their results are kept: the same command again does the rest`); };

  // 2. the code: judged is only what is here (HELP). Asked when a page has to be loaded at all
  const askHosts = async (slugs) => {
    const ask = [...new Set([...slugs].map((s) => new URL(buildOf(chosen.get(s))).origin))].filter((origin) => !late.has(origin)); if (!ask.length) return;
    await browse(o, null, async () => {
      const b = await front.openBrowser({ mode: 'chrome' }); try { const { newContext } = front; const ctx = await newContext(b, {}); for (const origin of ask) late.set(origin, await askCode(ctx, origin)); await ctx.close().catch(() => {}); } finally { await b.close().catch(() => {}); }
    });
  };
  if (fresh.size && o.stage !== 'prototype') {
    await askHosts(fresh);
    for (const [origin, files] of late) if (files.size) { console.log(`${origin} does not serve ${files.size} code file(s) as they are here: ${[...files].slice(0, 6).map(([f, x]) => `${f} (${x.why})`).join(', ')}`); log(o, 'late code', { host: origin, files: Object.fromEntries([...files].map(([f, x]) => [f, x.why])) }); }
  }
  const lateFor = (slug) => late.get(new URL(buildOf(chosen.get(slug))).origin) || new Map();
  const stands = await standing(o, { due, late, front, load }); if (due.length) log(o, 'pages that draw the same', { due: due.length, stands: stands.size });
  for (const k of stands.keys()) same.add(k);
  for (const x of redraw) if (!stands.has(x.key)) rmSync(x.file, { force: true }); // only a file it asks for changed: gate-all does not know of it and would take the old picture's result

  // 3. a page is measured first; only where it still fails is the live page looked at again (5.). A recheck that runs beside this one
  // may be replacing the references of the pages that failed: those wait for it
  const held = new Set(looksOf(out) ? looksDue(o).map((d) => d.slug) : []); const others = waitForLooks(out); const lookLane = lanes(Math.min(LIVE_LOADS, o.browsers)); const looked = [];

  // 4. page by page. A picture: gate-all's pixel and height criteria, one page at one width, one browser
  const shots = lanes(o.browsers + AHEAD); const failures = []; let reads = 0; let kept = 0;
  // `captured()` is called when the picture is on disk: what follows is the comparison, which needs no browser
  const pictures = async (w, slugs, captured = () => {}) => {
    const args = [join(HERE, 'gate-all.mjs'), '--width', String(w), '--no-probes', '--skip-existing', '--still', '--read', '--threshold', String(o.threshold), '--height-tol', String(HEIGHT_TOL), '--ref-captures', '1', '--tint', String(TINT), '--spots', '--compare-queue', ...(wants(w) ? ['--ref-actions'] : []), '--max-browsers', '1', '--state', o.state, ...o.pass];
    if (o.stage === 'prototype') args.push('--stage', 'prototype', ...(o.protoBase ? ['--proto-base', o.protoBase] : [])); else args.push('--coverage', o.coverage);
    if (o.edsHost) args.push('--eds-host', o.edsHost);
    const r = await run('node', [...args, '--only', slugs.join(',')], { heard: (t) => { if (/^captured /m.test(t)) captured(); } });
    for (const m of r.out.matchAll(/^compared (\S+) waited ([\d.]+) took ([\d.]+)$/gm)) log(o, 'compare', { slug: m[1], width: w, waited: Number(m[2]), took: Number(m[3]) });
    const t = readJson((r.out.match(/^run → (.+)$/m) || [])[1] || '');
    const over = r.out.match(/round cap .*reached or passed on [^—]*/); if (over) console.log(`${w}: ${over[0].trim()}`);
    if (t && [0, 2].includes(r.code)) return new Map(t.rows.map((x) => [x.slug, x]));
    const error = `gate-all exit ${r.code} ${last(r.err)}`; failures.push(`${slugs.length > 1 ? `${slugs.length} pages` : slugs[0]} ${w}: ${error}`); return new Map(slugs.map((slug) => [slug, { slug, error }]));
  };
  const rowsOf = new Map([...chosen.keys()].map((s) => [s, {}]));
  // the recorded passes first, one job a width: they open no browser
  await Promise.all(o.widths.map((w) => { const l = [...chosen.keys()].filter((s) => same.has(`${s} ${w}`)); return l.length ? lane(() => browse(o, null, async () => { for (const [s, row] of await pictures(w, l)) rowsOf.get(s)[w] = row; })) : null; }));

  /** What our page said in the load that took its picture (stitch-shot.mjs --read). null: it is read in a load of its own, which the log says: it could not be read there, or lacks a text of the live page (a widget can still be on its way: readPage waits for it). */
  const saidThere = (slug, w) => {
    const r = readJson(join(tableDir(o, w), slug, 'eds.read.json')); tags(slug, r); const lacks = r && !r.error ? lacksOf(slug, w)(r) : []; const why = !r ? 'no read beside its picture' : r.error || (lacks.length ? `${lacks.length} text(s) not there` : null);
    log(o, 'read', { slug, width: w, ...(why ? { alone: why } : { beside: true }) }); return why ? null : { ...r, look: fullLook(r.look) };
  };

  // `prev` = the page's record from before this check, `got` = what was read of it, `again` = after the second looks.
  // → the widths whose failure waits for its second look: the page is not judged then
  const judge = async (slug, { prev, got, again = false }) => {
    const p = chosen.get(slug); const build = buildOf(p); const rows = rowsOf.get(slug); const files = lateFor(slug);
    const allow = readJson(join(out, 'text-allow.json'), {}); // written by the second looks
    const away = awayOf(slug); const page = { slug, path: p.deployedPath || new URL(build).pathname, template: p.template || null, url: p.url, build, ...(prev.again ? { again: true } : {}), ...(prev.early ? { early: true } : {}), ...(prev.late ? { late: true } : {}), ...(prev.final ? { final: true } : {}), ...(prev.stopped ? { stopped: true } : {}), ...(sums.has(slug) ? { inputs: sums.get(slug) } : {}), widths: prev.build === build ? { ...prev.widths } : {} };
    const recorded = (w) => { const rec = readJson(join(tableDir(o, w), slug, 'pixel.json')) || {}; return (rec.capturesDropped || {}).at || null; }; // set only by a recorded pass, kept while it is reused
    for (const [w, what] of away) rows[w] = { slug, error: AWAY(what), away: true };
    const unseenState = (w) => stateOf({ doc: docPath(p), live: (referenceOf(o, slug, w)?.base || {}).capturedAt });
    const reuse = (w) => { if (away.has(w)) return false; const old = prev.widths[w]; const at = recorded(w); return !stands.has(`${slug} ${w}`) && old && (old.pass || old.owed) && !readOtherwise(old) && at && old.measuredAt === at && prev.build === build && stillAnswered(old.unseen, slug, w, () => unseenState(w)); };
    for (const w of o.widths) {
      const td = join(tableDir(o, w), slug); const wrong = notLive(readJson(join(td, 'origin.json')), w, o.pass.includes('--blocked'));
      if (wrong) { rows[w] = { slug, error: wrong }; for (const f of ['origin.png', 'origin.json', 'origin.capture.json', 'pixel.json']) rmSync(join(td, f), { force: true }); }
    }
    // one browser reads the build page at every width that needs it: overflow and text
    const toRead = o.widths.filter((w) => !got[w] && !reuse(w) && rows[w] && !(rows[w].error && rows[w].pct == null));
    for (const w of toRead) if (stands.has(`${slug} ${w}`)) got[w] = stands.get(`${slug} ${w}`); else if (!liveSide(o, slug, w)) got[w] = { error: 'no live snapshot (reference.mjs freeze)' };
    for (const w of toRead) if (!got[w]) got[w] = saidThere(slug, w); // in the state of its picture, as the live page was read
    const open = toRead.filter((w) => !got[w]);
    let ruled = false; // the source's rule for its pictures is said once per page
    /** A width without its actions: → { read, measuredAt, ok: picture, text and links pass }. */
    const see = (w) => {
      const at = recorded(w); const old = prev.widths[w]; const td = join(tableDir(o, w), slug); let read; let measuredAt = at;
      if (reuse(w)) { read = { overflow: old.overflow, missing: [], look: old.look, notes: old.notes, pictures: old.pictures, late: old.late, data: old.data, mark: old.mark, first: old.first, jumps: old.jumps, unsure: old.unsure, follows: old.follows, cards: old.cards, above: old.above, refusedBy: old.refusedBy, heads: old.heads, designs: old.designs, day: old.day, later: old.later, lapsed: old.lapsed, steps: old.steps, spaces: old.spaces, unseen: old.unseen, unseenAt: old.unseenAt }; if (!again) kept += 1; } else if (got[w]) {
        read = got[w]; const live = liveSide(o, slug, w); if (live && !again) reads += 1;
        const old1 = stands.has(`${slug} ${w}`) ? [] : (read.code || []).filter((f) => files.has(f));
        if (old1.length) { rows[w] = { slug, error: lateReason(old1, files) }; measuredAt = null; rmSync(join(td, 'pixel.json'), { force: true }); read = null; } else if (!read.error) {
          const text = textRead(live, read, allow[slug]); const here = readJson(join(td, 'eds.capture.json')) || {};
          const items = [...emptyItems(live.empty), ...stillItems(readJson(seenFile(outDir(o), slug)), w)]; const unseen = judgedUnseen(items, { slug, width: w, answers: answersNow(), now: items.length ? unseenState(w) : {} });
          const how = { changes: changing([...new Set([...WIDTHS, ...o.widths])].map((x) => ((referenceOf(o, slug, x) || {}).base || {}).embeds)), own: [live.url, build].map((x) => { try { return new URL(x).host; } catch { return null; } }).filter(Boolean) };
          read = { ...text, ...changingText(referenceOf(o, slug, w)?.base?.other), ...turning(turnsAt(o, slug, w), here.timers), stands: stoodStill(live, here), follows: onlyOurs(live, here), cards: deadCards(live, read), above: read.above, jumps: read.jumps, reach: read.reach, refusedBy: read.refusedBy, heads: lostHeads(live, read.heads), notes: [...embedNotes(live.embeds, here.embeds, how), ...filmNotes(live.films, here.films), ...brokenNotes(referenceOf(o, slug, w)?.base?.broken, here.leaves, w), ...moveNotes(live.moves, here.moves, w, here.less, here.lessDiffers), ...(here.stuckNotes || []).map((n) => `${w}: the note "${n.slice(0, 60)}" is open in our picture: a press on its control closed nothing, on the live page it closes`)], content: [...embedProblems(live.embeds, here.embeds, how), ...filmProblems(live.films, here.films, live.height), ...entranceProblems(live, here), ...moveProblems(live.moves, here.moves, MOVE_WIDTHS.includes(Number(w))), ...unseen.problems, ...text.content], ...(unseen.unseen.length ? { unseen: unseen.unseen, unseenAt: { doc: docPath(p), dir: live.dir } } : {}) };
          const px = readJson(join(td, 'pixel.json')); const drift = driftHint(px, live, got[w]); const tall = drift || heightHint(px, live.pictures, got[w].pictures); const rule = tall && !ruled && (!drift || / of the picture "/.test(drift)) ? frameLine(slug) : ''; ruled ||= !!rule; const step = drift ? null : stepHint(px, live, got[w]); const hints = [step, rule ? `${tall}. Measured on the source, first one: ${rule}` : tall, copyHint(live.pictures, got[w].pictures, live, px)].filter(Boolean); if (hints.length) read.drift = hints.join('; '); if (px?.recoloured) read.content.push(...photoProblems(px.recoloured, liveWidths(o, slug))); read.steps = stepsOff(px); read.spaces = hardSpaces(live, got[w], px?.spots); // beside the percentage; and what no percentage shows
          const high = again ? { of: 0 } : heights(live.pictures, got[w].pictures); if (high.of) logStep(o, 'picture heights', { slug, width: Number(w), ...high, ...(px?.pictures ? { inside: px.pictures } : {}), ...(tall ? { hint: drift ? 'drift' : 'pictures' } : {}), ...(step ? { step: true } : {}) });
        }
      }
      if (read && (readJson(join(tableDir(o, w), 'masks.json')) || {})[slug]) read.handMask = true;
      const ref = referenceOf(o, slug, w); if (read && ref) read.reference = badReference(ref.base);
      const second = read && ref && stateText(ref.base.other); if (second) read.notes = [...(read.notes || []).filter((n) => !/^\d+: compared with a second state/.test(n)), `${w}: ${second}`];
      return { read, measuredAt, ok: away.has(w) || widthResult(rows[w], read).pass, reused: reuse(w) };
    };
    // the actions are used once the page passes without them at every width: in the load that reads it where the last widths are read, else in one of their own
    const seen = {}; const told = {}; const all = Promise.all(o.widths.map((w) => new Promise((ok) => { told[w] = () => { if (!seen[w]) seen[w] = see(w); ok(seen[w].ok); }; }))).then((l) => l.every(Boolean));
    for (const w of o.widths) if (!open.includes(w)) told[w]();
    const dueNow = (w) => acts.get(`${slug} ${w}`) === 'now' && !used.has(`${slug} ${w}`); const giveUp = () => { for (const w of o.widths) ended(slug, w); }; // nobody waits for its menus
    const inLoad = o.widths.every((w) => (open.includes(w) ? rows[w].pass : seen[w].ok)) ? open.filter(dueNow) : []; const opening = isHome(chosen.get(slug)) && !Object.values(prev.widths || {}).some((r) => r.actions || r.fails > 0); const newMenu = o.widths.filter((w) => dueNow(w) && !((prev.widths || {})[w] || {}).actions && firstWithMenu(slug, w)); if (!inLoad.length && open.length && !opening && !newMenu.length) giveUp();
    await Promise.all(inLoad.map((w) => menusFirst(slug, w)));
    if (open.length) await lane(() => browse(o, null, async () => {
      const b = await front.openBrowser({ mode: 'chrome' });
      try {
        await pool([...open.filter((w) => !inLoad.includes(w)), ...inLoad], 3, async (w) => {
          const act = inLoad.includes(w) && use(slug, w); const read = await load(b, slug, build, w, [], act && Object.assign(async (tab, r, own, drawn) => { got[w] = { ...r, look: drawn }; told[w](); return await all ? act(tab, r, own) : null; }, { next: act.next, end: act.end }));
          if (seen[w] && read.error && await all) used.set(`${slug} ${w}`, { error: read.error }); else if (read.used && read.used.error) used.set(`${slug} ${w}`, read.used); if (!seen[w]) got[w] = read; told[w]();
        });
      } finally { await b.close().catch(() => {}); }
    }), true);
    // or where it failed before and still does: what its actions do wrong is on the list while it has rounds left. The home page's, with the menus, are
    // on it from its first check on: their repair takes as long as that of the pictures. So are those of the first page with another menu
    const known = opening || Object.values(prev.widths || {}).some((r) => r.fails > 0); const early = !await all && (known || newMenu.length > 0); const judged = (w) => rows[w] && !rows[w].error && seen[w].read && !seen[w].read.error;
    const rest = await all || early ? o.widths.filter((w) => dueNow(w) && (!early || (judged(w) && (known || newMenu.includes(w))))) : []; if (rest.length) { await Promise.all(rest.map((w) => menusFirst(slug, w))); await actNow(slug, rest); } giveUp();
    await watchOurs(slug, build, seen); await allDay(slug, build, seen, got); await daysOn(slug, build, seen, got); await pressCards(slug, build, seen); await menuReach(slug, seen);
    const old = filesLeft(p); for (const x of Object.values(seen)) if (x.read && !x.read.error) x.read.files = old;
    const own = Object.keys(entriesOf.get(slug) || {}).filter((k) => k.startsWith('block ')).map((k) => k.slice(6)); const asks = {}; // the files it asked for, as they are now
    for (const w of o.widths) { const l = reuse(w) ? (prev.widths[w] || {}).asked : got[w] && got[w].asked && Object.fromEntries(filesAsked(got[w].asked, own).map((f) => [f, noteOf(f, began)])); if (l && Object.keys(l).length) asks[w] = l; }
    // what no check presses, on either side: the page passes with an answer only
    const pressed = (w, read) => {
      const items = pressItems(read.actions.notes); const before = (read.unseen || []).filter((x) => x.kind !== 'press'); const { unseen, problems } = judgedUnseen(items, { slug, width: w, answers: answersNow(), now: items.length ? unseenState(w) : {} });
      read.unseen = [...before, ...unseen]; read.content = [...(read.content || []), ...problems]; if (unseen.length) read.unseenAt ||= { doc: docPath(p), dir: liveSide(o, slug, w).dir };
    };
    const wait = [];
    for (const w of o.widths) {
      const old = prev.widths[w]; const { read, measuredAt } = seen[w]; const compared = wants(w) && (acts.get(`${slug} ${w}`) === 'still' || used.has(`${slug} ${w}`)); if (compared && !again && !used.has(`${slug} ${w}`)) actsKept += 1;
      if (compared && read && !read.error) {
        const a = await actionsOf(slug, w, (old || {}).actions); if (a.error && early && !seen[w].ok) read.notes = [...(read.notes || []), a.error]; else { read.actions = a; pressed(w, read); } // an error uses no round: this width failed without its actions already
      }
      const ref = referenceOf(o, slug, w);
      const result = () => { const r = { ...widthResult(rows[w], read), measuredAt, ...(docs.get(slug) ? { doc: docs.get(slug) } : {}), ...(asks[w] ? { asked: asks[w] } : {}) }; return wants(w) && !compared && r.pass ? owe(r, acts.get(`${slug} ${w}`) === 'none' ? UNRECORDED : OWED) : r; }; let now = result();
      const failed = lookAgain(old) && lookAgain(now); const kept1 = !!ref && (ref.states || []).length > 0; // a load that is here already is tried at the first failure, without a visit
      if ((failed && mayHelp(ref, now, roundsOf(prev) + 1)) || (kept1 && lookAgain(now))) { // it failed before, and still does: not without a second look
        if (!again) { wait.push(w); const same = prev.build === build && prev.inputs === page.inputs; page.widths[w] = { ...now, look: (old || {}).look, fails: (old || {}).fails || 0, tried: failed ? undefined : 'kept', ...(o.stage !== 'prototype' && isHome(p) ? { counts: roundsUsed(old, timesUp(old, lostAgain(old, now, same), same)) } : {}) }; continue; }
        if (failed && needsLook(ref, now) && read && !read.reference) { read.reference = NO_LOOK; now = result(); }
      }
      now = timesUp(old, lostAgain(old, now, prev.build === build && prev.inputs === page.inputs), prev.build === build && prev.inputs === page.inputs);
      // a round is a failed check of a page that was changed since the last one
      const fails = roundsUsed(old, now);
      page.widths[w] = fails ? { ...now, fails } : now;
    }
    const owes = Object.values(page.widths).some((r) => r.owed) && Object.values(page.widths).every((r) => r.pass || r.owed || r.away);
    page.rounds = roundsOf(prev) + Number(!owes && Object.values(page.widths).some((r) => r.pct != null) && !(prev.inputs && prev.inputs === page.inputs));
    if (entriesOf.has(slug)) page.inputs = madeSum(gateAll, entriesOf.get(slug), page.widths, true);
    page.at = new Date().toISOString(); if (wait.length) {
      writeJson(pageFile(slug), { ...page, pending: String(wait[0]), ...me(), before: beforeOf(prev, roundsOf(prev)), ...(o.stage !== 'prototype' && isHome(p) ? { looks: process.pid } : {}) }); const changing = [...(allow[slug] || []).map((x) => x.text), ...o.widths.flatMap((w) => { const l = liveSide(o, slug, w); return l ? l.items.filter((i) => i.text && (i.variable || l.variable.some((v) => i.y < v.y + v.h && i.y + i.h > v.y))).map((i) => i.text) : []; })];
      const line = finalNow(page.widths, wait, { changing, late: o.widths.filter((w) => { const r = seen[w].read; return r && ((r.arrived || {}).came > 0 || (r.late || []).length); }) }); if (!page.final) console.log(finalLine(slug, line)); log(o, 'fails again', { slug, now: line.now.length, again: line.again.length }); return wait;
    }
    writeJson(pageFile(slug), page); const row = pageRow(page); pages.push(row); const said = verdict(prev, page); if (said) log(o, 'verdict', said);
    if (fresh.has(slug)) console.log(`[${pages.length}/${chosen.size}] ${slug}: ${row.pass ? 'pass' : row.owed ? row.reasons.join('; ') : row.final && !row.lost ? `✗ ${FAILED_FINAL}` : `${row.lost ? '' : '✗ '}${row.reasons.join('; ').slice(0, 200)}`}`);
    const back = fresh.has(slug) && o.stage !== 'prototype' && isHome(chosen.get(slug)) && homeAgain({ slug, row, fails: Math.max(...Object.values(page.widths).map((r) => r.fails || 0)), again: !!page.again, early: !!page.early || !!page.late, left: chosen.size - pages.length }); if (back) { console.log(back); onceRepaired(slug, page); }
    if (Date.now() - written > 20000) summarize();
    return wait;
  };
  const order = judgeOrder([...chosen.values()].map((p) => { const { x, kind, late: again } = waiting(p.slug); return { slug: p.slug, home: isHome(p), kind, failed: Object.values(x.widths || {}).some((r) => !r.pass && !r.owed), at: x.at || '', opens: first.first.includes(p.slug), late: again }; }));
  order.forEach((slug, i) => turn.set(slug, i));
  // the features, beside the pages: after the home page and those judged for the first time (features-beside.mjs). Not in a check of the home page beside another one
  const seenOnce = new Map(order.map((slug) => { let done; const p = new Promise((ok) => { done = ok; }); return [slug, { p, done, first: isHome(chosen.get(slug)) || !Object.keys((readJson(pageFile(slug)) || {}).widths || {}).length }]; }));
  const everyType = () => { const types = new Map(); for (const p of rosterOf(o, { gateAll, chosen: new Map(), more: false, all: false, pageFile }).open) types.set(p.type, types.get(p.type) || p.tried); return [...types.values()].every(Boolean); };
  const homeSlug = ((readJson(o.state) || {}).pages || []).find((p) => p && p.slug && p.url && pathOf(p.url) === site)?.slug || order.find((slug) => isHome(chosen.get(slug)));
  const featuresEnd = o.stage === 'prototype' || beside ? async () => [] : featuresBeside({ origin: features.origin, first: Promise.all([...seenOnce.values()].filter((x) => x.first).map((x) => x.p)), ready: () => !(late.get(features.origin) || new Map()).size && everyType(), home: homeSlug && pageFile(homeSlug), browsers: o.browsers, children, log: (step, more) => log(o, step, more) });
  const judgeAll = async (slug) => {
    const away = awayOf(slug); const todo = o.widths.filter((w) => !same.has(`${slug} ${w}`) && !away.has(w)); const files = lateFor(slug); const build = buildOf(chosen.get(slug));
    // looks at the home page end when a newer check of it begins: that one waits for them alone, not for those of the other pages
    const looks = () => { const x = (readJson(pageFile(slug)) || {}).looks; return !!x && x !== process.pid && alive(x); }; if (looks()) while (looks()) await new Promise((ok) => { setTimeout(ok, 300); }); else if (held.has(slug)) await others;
    const prev = readJson(pageFile(slug)) || { widths: {} }; const got = {};
    if (todo.length && files.size) { // does this page use a file the host serves an older version of? Then there is nothing to photograph
      const read = await lane(() => browse(o, null, async () => { const b = await front.openBrowser({ mode: 'chrome' }); try { return await load(b, slug, build, todo[0]); } finally { await b.close().catch(() => {}); } }));
      const old = (read.code || []).filter((f) => files.has(f)); if (old.length) { // it stays unjudged and keeps what passed before: that may stand when the host has the new file
        const x = { ...readJson(pageFile(slug)), why: lateReason(old, files) }; writeJson(pageFile(slug), x); const row = pageRow(x); pages.push(row); console.log(`[${pages.length}/${chosen.size}] ${slug}: ${x.why}`); return;
      }
    }
    const shoot = (ws, takes = 1) => Promise.all(ws.map((w) => shots(async () => { let row; await lane(async () => {
      // a page without a recorded pass is photographed again: gate-all --skip-existing would reuse its last picture, taken
      // before the fix (a passed page keeps only its record, which is its reuse key)
      const d = join(tableDir(o, w), slug); await openSmall(o, slug, w);
      if (!(readJson(join(d, 'pixel.json')) || {}).capturesDropped) for (const f of ['eds.png', 'eds.json', 'eds.capture.json', 'eds.read.json', 'diff.png']) rmSync(join(d, f), { force: true });
      const what = { step: 'picture', slug, width: w, ...(takes > 1 ? { alone: true } : {}) }; await browse(o, what, async () => { const cap = join(d, 'eds.capture.json'); const from = Date.now(); await new Promise((free) => { row = pictures(w, [slug], free).finally(free); });
        if (existsSync(cap) && statSync(cap).mtimeMs >= from - 1000) { const c = readJson(cap) || {}; what.steps = c.seconds; if (typeof c.still === 'string') what.restless = c.still; } else what.reused = true; }, takes); // a recorded pass that still holds takes no picture
    }); rowsOf.get(slug)[w] = (await row).get(slug); })));
    // a picture the machine lost says nothing about the page: once more, with every browser place for itself. Lost again, the width is not judged
    const lost = () => todo.filter((w) => { const x = rowsOf.get(slug)[w]; return x && x.error && x.pct == null && lostPicture((readJson(join(tableDir(o, w), slug, 'eds.json')) || {}).error); });
    const shootAll = async () => { await shoot(todo); const once = lost(); if (!once.length) return; log(o, 'pictures lost', { slug, widths: once }); await shoot(once, o.browsers);
      for (const w of lost()) { const x = rowsOf.get(slug)[w]; const why = lostPicture(readJson(join(tableDir(o, w), slug, 'eds.json')).error); rowsOf.get(slug)[w] = { ...x, lost: why, error: `not judged: ${why}, twice, the second time alone on this machine. No round is used this time; if nothing of the page changes and the next check says it again, it counts: look for a script of the page that never ends` }; } };
    await shootAll(); const wait = await judge(slug, { prev, got }); seenOnce.get(slug).done(); if (!wait.length) return;
    // 5. the second look, where the page still fails. What the live page changed is measured again, the rest stands
    // The home page's faults are told as soon as the frozen picture and a second look agree, while the further looks go on; a newer check of it ends those
    await waitForLooks(out); const release = holdLooks(out); const moved = []; const home = o.stage !== 'prototype' && isHome(chosen.get(slug)); const file = () => readJson(pageFile(slug)) || { widths: {} }; const over = () => home && file().by !== process.pid;
    const heard = new Map(); let told = false; const hear = (w, x) => {
      heard.set(w, x); if (!home || over()) return; const f = file(); const put = (widths) => writeJson(pageFile(slug), { ...f, widths: { ...f.widths, ...widths } });
      if (told) { if (x !== 'moved') return; const { said, ...r } = f.widths[w]; put({ [w]: r }); console.log(takenBack(slug, w)); log(o, 'taken back', { slug, width: w }); return; }
      if (!wait.every((k) => heard.has(k)) || ![...heard.values()].includes('more')) return; const at = (k) => [...heard].filter(([, v]) => v === k).map(([k2]) => k2);
      const line = homeTold({ slug, widths: f.widths, more: at('more'), moved: at('moved'), again: !!f.again, early: !!f.early || !!f.late }); if (!line) return;
      told = true; put(Object.fromEntries(wait.filter((k) => heard.get(k) !== 'moved').map((k) => [k, { ...f.widths[k], said: true }]))); console.log(line); log(o, 'told', { slug, more: at('more') });
    };
    try { await Promise.all(wait.map((w) => lookLane(async () => { if (over()) return; const file = readJson(pageFile(slug)) || { widths: {} }; if (!mayHelp(referenceOf(o, slug, w), file.widths[w], roundsOf(file))) { moved.push(w); hear(w, 'moved'); return; } const changed = await look({ ...o, slug, width: w, visit: file.widths[w]?.tried !== 'kept' && (needsLook(referenceOf(o, slug, w), file.widths[w]) || oneMore(referenceOf(o, slug, w), roundsOf(file))), ...(home ? { over, agreed: () => hear(w, 'more') } : {}) }); if (changed !== null) looked.push(changed); if (changed) moved.push(w); hear(w, changed ? 'moved' : 'same'); }))); } finally {
      if (over()) { const { looks, ...f } = file(); writeJson(pageFile(slug), { ...f, widths: Object.fromEntries(Object.entries(f.widths).map(([w, r]) => [w, moved.includes(Number(w)) ? uncounted(r) : counted(r)])) }); } release();
    }
    if (over()) { pages.push(pageRow({ ...file(), pending: String(wait[0]), why: 'not judged here: a newer check of it has begun, that one says how it is' })); console.log(`[${pages.length}/${chosen.size}] ${slug}: a newer check of it has begun, that one says how it is`); log(o, 'looks ended', { slug }); return; }
    await shoot(moved); await judge(slug, { prev, got, again: true });
  };
  await closeOld(o, chosen); await Promise.all(order.map((slug) => judgeAll(slug).then(() => keepSmall(o, slug, !!pageRow(readJson(pageFile(slug)) || {}).pass)).then(() => tellUnsafe(o)).finally(() => { seenOnce.get(slug).done(); for (const w of o.widths) ended(slug, w); })));
  if (looked.length) console.log(`looked again at the live page where a page still failed: ${looked.length} page × width, it had changed on ${looked.filter(Boolean).length}`);
  log(o, 'pictures');

  // 6. the last check. Owed actions are used when nothing else is open: every page of the list has its document, is judged with the code of now and
  // passes without them (one the live site did not give holds nobody up, nor one set aside for good: while its --again is still to come, shared code
  // changes once more. The home page's do not wait for that). Also those of pages this check was not asked for
  const stillOpen = []; const repairs = []; let settled = 0;
  const settle = async () => {
    const files = readdirSync(join(out, 'pages')).filter((f) => f.endsWith('.json')).map((f) => readJson(join(out, 'pages', f))).filter(Boolean); if (!files.some((p) => Object.values(p.widths || {}).some((r) => r.owed))) return;
    const everyone = pagesToCheck({ ...o, only: null }, { state: readJson(o.state), coverage: readJson(o.coverage), gateAll, has: (url) => existsSync(docFile(url)) }); const at = new Map(everyone.pages.map((p) => [p.slug, p]));
    const urls = new Set(((readJson(o.state) || {}).pages || []).filter((p) => p && p.url).map((p) => p.slug)); const entries = gateAll.localInputs({ stage: o.stage, coverage: readJson(o.coverage) }); const todo = [];
    for (const slug of listed(o).keys()) {
      const p = chosen.get(slug) || at.get(slug); const x = files.find((f) => f.slug === slug) || {}; const ws = Object.values(x.widths || {}); const why = (t) => stillOpen.push(`${slug} (${t})`);
      if (!p) { if (urls.has(slug)) why('not built yet'); continue; }
      if (ws.some((r) => (r.fails || 0) >= ROUNDS)) { if (!x.again) repairs.push(`${slug} (set aside: its --again, once, is still to come)`); continue; } const missing = notFrozen(o, slug); if (missing) { if (!/not captured/.test(missing) || freezeSays().running) why('no live pictures yet'); continue; }
      if (unrecorded(o, slug).length) { if (freezeSays().running) why('its live actions are still being recorded'); continue; }
      if (x.pending) { why('not judged yet'); continue; } if (o.widths.some((w) => !(x.widths || {})[w])) { why('not judged yet'); continue; } if (!ws.every((r) => r.pass || r.owed || r.away)) { why('fails'); continue; }
      const local = entries(p); const now = local.unresolved.length || !local.content ? null : gateAll.inputEntries(local); const build = buildOf(p); const doc = docOf(build);
      const judgedNow = now && pages.some((r) => r.slug === slug) && x.inputs === madeSum(gateAll, now, x.widths);
      if (!now || !(judgedNow || o.widths.every((w) => x.widths[w].away || (recordOf(o, { p, w, prev: x, now, build, gateAll, doc }) || {}).same))) { why('changed since it was judged'); continue; }
      const owed = o.widths.filter((w) => x.widths[w].owed && x.widths[w].timeUp === undefined); if (owed.length) todo.push({ slug, p, x, owed });
    }
    if (repairs.length && !stillOpen.length) todo.splice(0, todo.length, ...todo.filter((t) => isHome(t.p))); stillOpen.push(...repairs); if (stillOpen.length > repairs.length || !todo.length) return;
    const follows = (slug) => Number(todo.find((t) => t.slug === slug).owed.some((w) => (liveActions(o, slug, w) || {}).first?.header.same)); todo.sort((a, b) => follows(a.slug) - follows(b.slug)); // the page its menus are used on goes first
    for (const [i, t] of todo.entries()) { chosen.set(t.slug, t.p); turn.set(t.slug, i); for (const w of t.owed) expect(t.slug, w); writeJson(pageFile(t.slug), { ...t.x, pending: String(t.owed[0]), ...me() }); }
    console.log(repairs.length ? 'the owed actions of the home page are used now' : `nothing else is open: the owed actions of ${todo.length} page(s) are used now`); await askHosts(todo.map((t) => t.slug));
    await Promise.all(todo.map(async ({ slug, x, owed }) => {
      try { await Promise.all(owed.map((w) => menusFirst(slug, w))); await actNow(slug, owed); } finally { for (const w of owed) ended(slug, w); }
      const page = { ...x, widths: { ...x.widths }, at: new Date().toISOString() }; for (const w of owed) { const now = lostAgain(x.widths[w], withActions(x.widths[w], await actionsOf(slug, w, null)), true); const { fails: was, ...r } = now; const fails = roundsUsed(x.widths[w], now); page.widths[w] = fails ? { ...r, fails } : r; }
      writeJson(pageFile(slug), page); const row = pageRow(page); const i = pages.findIndex((r) => r.slug === slug); if (i < 0) pages.push(row); else pages[i] = row; settled += 1; console.log(`[${settled}/${todo.length}] ${slug}: ${row.pass ? 'pass' : `✗ ${row.reasons.join('; ').slice(0, 200)}`}`);
    }));
    log(o, 'owed actions', { pages: todo.length });
  };
  if (o.stage !== 'prototype' && o.widths.some(wants)) await settle();

  // a check with --only does not judge the pages whose shared code it saw change: they are named, and record-delivery does not take them as checked
  if (o.only && o.stage !== 'prototype') {
    const others = pagesOf({ ...o, only: null }, gateAll).pages.filter((p) => !pages.some((r) => r.slug === p.slug)).map((p) => ({ p, x: readJson(pageFile(p.slug)) })).filter(({ x }) => x && Object.values(x.widths || {}).some((r) => r.pass || r.owed));
    for (const slug of changedSince(others.map(({ x }) => x), { gateAll, coverage: readJson(o.coverage) })) older.add(slug);
    for (const { p, x } of others) if (x.build !== buildOf(p)) older.add(p.slug);
  }
  // of the whole site, not of this check
  const openPages = ((readJson(o.state) || {}).pages || []).filter((p) => p && p.slug && p.url && !p.duplicateOf).filter((p) => { const x = readJson(pageFile(p.slug)); return !x || !pageRow(x).pass; }).length; const featureLines = await featuresEnd(openPages); await readFeatures();
  // 7. where the failing pictures differ: the comparison has found it already. Nothing is loaded after the last verdict, so the next check can start
  summarize();
  const uses = [...used.values()].filter((u) => u.ok).length; const lostOnes = pages.filter((r) => r.lost); const flagged = pages.filter((r) => !r.pass && !r.owed && !r.lost); const owing = pages.filter((r) => r.owed); const silent = pages.map((r) => ({ slug: r.slug, ws: unrecorded(o, r.slug) })).filter((x) => x.ws.length); const passing = pages.length - flagged.length - owing.length - lostOnes.length; const places = pickDetails(flagged, Infinity).map((d) => whereItDiffers(o, d));
  for (const v of places) writeJson(detailFile(o, v), v);
  unfinished = null; summarize(); stopped = null;
  // one order only: a home page that failed comes before the types that have no page yet. Another check may have passed it since
  const homeRow = o.stage === 'prototype' ? null : flagged.find((r) => isHome(chosen.get(r.slug))); const homeNow = homeRow && readJson(pageFile(homeRow.slug)); const next = homeNow && !pageRow(homeNow).pass ? homeNext({ slug: homeRow.slug, row: homeRow, fails: Math.max(...Object.values(homeNow.widths).map((r) => r.fails || 0)), again: !!homeNow.again, early: !!homeNow.early || !!homeNow.late }) : null;
  if (o.stage !== 'prototype' && !next && flagged.some((r) => !isHome(chosen.get(r.slug)))) {
    const f = join(out, 'unbuilt.json'); const u = unbuiltTypes((readJson(o.state) || {}).pages, documents(), readJson(f)); if (u.line) console.log(u.line); writeJson(f, { types: u.types, times: u.times });
  }
  const young = existsSync(INDEX) && youngLine(pages.map((r) => readJson(pageFile(r.slug)) || {}).map((x) => ({ ...x, pass: Object.values(x.widths || {}).every((r) => r.pass || r.owed) })), statSync(INDEX).mtimeMs); if (young) console.log(young);
  const atEnd = flagged.filter((r) => r.final); for (const r of atEnd) { flagged.splice(flagged.indexOf(r), 1); console.log(`✗ ${r.slug} — ${FAILED_FINAL}. What is off stands in ${join(out, 'summary.md')}, for the owner`); }
  if (o.stage !== 'prototype') for (const l of finalLines(pages.map((r) => ({ slug: r.slug, pass: r.pass, now: fresh.has(r.slug), page: readJson(pageFile(r.slug)) })))) console.log(l);
  for (const r of flagged.sort((a, b) => (b.pct || 0) - (a.pct || 0)).slice(0, 20)) console.log(`✗ ${r.slug} — ${r.reasons.join('; ')}`);
  if (flagged.length > 20) console.log(`… and ${flagged.length - 20} more in ${join(out, 'summary.md')}`);
  refusedLines(flagged.map((r) => readJson(pageFile(r.slug))).filter(Boolean)).slice(0, 10).forEach((l) => console.log(l));
  const bare = wordlessLine(pages.map((r) => readJson(pageFile(r.slug))).filter(Boolean)); if (bare) console.log(bare);
  if (flagged.length && existsSync(join(out, 'log.jsonl'))) unmovedLines(flagged, readFileSync(join(out, 'log.jsonl'), 'utf8').split('\n')).slice(0, 10).forEach((l) => console.log(l));
  const told = o.detail ? pickDetails(flagged, o.detailMax) : []; for (const d of told) console.log(sayPlaces(o, places.find((v) => v.slug === d.slug && v.width === d.width)));
  if (told.length) console.log(`  where that and the reasons above do not explain a page: check-once.mjs detail ${told[0].slug} --width ${told[0].width} (this one; about a minute each) lists what is missing, too much or elsewhere, part by part`);
  for (const r of lostOnes) console.log(`${r.slug} — ${r.reasons.join('; ')}. The same command again takes it once more`);
  const otherWay = silent.filter((x) => x.ws.some((w) => otherVersion(o, x.slug, w))); if (silent.length) console.log(`cannot pass yet, the live page's menus and actions are not recorded${otherWay.length ? ` by this version of the scripts (${otherWay.length === silent.length ? 'there are records' : `of ${otherWay.map((x) => x.slug).join(', ')} there are records`} of another one, which are not compared)` : ''}: ${silent.map((x) => `${x.slug} (${x.ws.join(', ')})`).join(', ')}. ${freezeSays().running ? 'The running freeze takes them once more' : `Start ${FREEZE_JOB} again, it takes only what is missing`}, then check. No round is used by it, and the pictures are judged: repair what they show`);
  if (tagged.size) { const hosts = [...new Set([...tagged.values()].flat())]; console.log(`${tagged.size} page(s) ask for measuring services on this test address (${some([...tagged.keys()])}: ${hosts.slice(0, 4).join(', ')}${hosts.length > 4 ? ` and ${hosts.length - 4} more` : ''}). Nothing left this browser, but every other visitor of it is counted in the customer's figures: load tags only on the customer's own domain (dynamics/reference/martech.md)`); log(o, 'measuring kept in', { pages: tagged.size, hosts }); }
  // of a page that passes this stands in summary.md only: to change it for that alone costs a check of it. Here where it, or one of its own blocks, is changed anyway
  if (o.stage !== 'prototype') { const own = (slug) => Object.keys((chosen.has(slug) && inputs(chosen.get(slug)).blocks) || {}).filter((b) => !/^(header|footer|fragment)$/.test(b)); const tall = heightsAnyway(pages, own); tall.slice(0, 3).forEach((l) => console.log(`while you repair it: ${l} than on the live page. Fails nothing, needs no check of its own`)); if (tall.length > 3) console.log(`… and ${tall.length - 3} more such pages in ${join(out, 'summary.md')}`); }
  // the same for its texts: here for a page that is repaired anyway
  const hard = pages.filter((r) => !r.pass && !r.owed && !r.lost).map((r) => spacesLine(r.slug, r.widths)).filter(Boolean); hard.slice(0, 5).forEach((l) => console.log(`hint: ${l}`)); if (hard.length > 5) console.log(`… and ${hard.length - 5} more such pages in ${join(out, 'summary.md')}`);
  if (fromWhere(pages)) console.log(fromWhere(pages)); if (noTimeLine(pages)) console.log(noTimeLine(pages)); if (alikeLine(pages)) console.log(alikeLine(pages)); if (notComeLine(pages)) console.log(notComeLine(pages)); if (overLine(pages)) console.log(overLine(pages)); const open = openNotes(pages);
  open.slice(0, 10).forEach((l) => console.log(l)); if (open.length > 10) console.log(`… and ${open.length - 10} more such lines in ${join(out, 'summary.md')}`);
  const door = o.stage === 'prototype' ? [] : await ownBrowsers(); door.filter((l) => !/^REPAIR/.test(l)).forEach((l) => console.log(l)); const mend = [...door.filter((l) => /^REPAIR/.test(l)), ...openRepairs(pages), ...features.repairs, ...(byHand ? blockRepairs() : [])]; mend.slice(0, 10).forEach((l) => console.log(l)); if (mend.length) console.log(`${mend.length} line(s) to REPAIR${mend.length > 10 ? `, all in ${join(out, 'summary.md')}` : ''}: they fail no page. Do this before you check all pages once more, in one go with what else changes in that code: a change of a shared block after that check makes every page due again`);
  if (o.stage !== 'prototype' && !byHand && wasSaid()) console.log(handNow());
  const slow = owing.filter((r) => Object.values(r.widths).some((x) => x.timeUp !== undefined)); for (const r of slow) { const n = Object.values(r.widths).map((x) => x.timeUp).filter((x) => x !== undefined); console.log(`${r.slug} — ${r.reasons.join('; ')}. ${n.includes(0) ? `Start ${FREEZE_JOB}: it uses the live page once more, then check` : n.every((x) => x > 1) ? 'So it was in the check before: it stays open, list it in the report' : 'The next check uses them again; nothing to repair'}`); }
  const styled = owing.filter((r) => !silent.some((x) => x.slug === r.slug) && !slow.includes(r)); if (styled.length) console.log(`${OWED} (not passed yet: only shared styles changed since): ${some(styled.map((r) => r.slug))}. The check that finds nothing else open uses them: when the rest passes, check${o.edsHost ? ` --eds-host ${o.edsHost}` : ''} without --only. Open: ${some(stillOpen) || 'nothing: run it now'}`);
  console.log(`check: ${passing} of ${pages.length} page(s) pass at ${o.widths.join(', ')} px (${reads} page loads, ${kept} reused)${o.widths.some(wants) ? `, actions used on ${uses} page × width, ${actsKept} not again` : ''} → ${join(out, 'summary.md')}`);
  const later = o.stage !== 'prototype' && dueAgain(passing, pages.length); if (later) console.log(later); featureLines.forEach((l) => console.log(l)); sayClosed();
  if (older.size) console.log(`not checked with the code of now: ${some([...older])}. They passed before it changed: when these pages pass, one check without --only, before you finish`);
  if (o.stage !== 'prototype') { // published, or captured, while this check worked
    const more = pagesOf({ ...o, only: null }, gateAll).pages.map((p) => p.slug).filter((slug) => !chosen.has(slug) && !aside.some((a) => a.slug === slug) && !existsSync(pageFile(slug)) && !notFrozen(o, slug));
    if (more.length) console.log(`${more.length} more page(s) can be checked now: ${some(more)}. ${freezeSays().running ? 'Do not wait for the capture of the others' : 'Check them next'}`);
  }
  took.sort((a, b) => a.s - b.s); if (took.length) log(o, 'reads', { n: took.length, median: took[took.length >> 1].s, longest: took.at(-1), stopped: unread.size });
  log(o, 'done', { pass: passing, of: pages.length, owed: owing.length, left: left.length, loads: reads, reused: kept, actions: uses, actionsKept: actsKept });
  if (next && failures.length) console.log(next);
  if (failures.length) throw new Error(`${failures.length} picture(s) could not be judged, the other results stand:\n${failures.slice(0, 8).join('\n')}`);
  if (next) console.log(next);
  return flagged.length || atEnd.length || owing.length || lostOnes.length || aside.length || left.length ? 2 : 0;
}
/** Why a page that uses these files is not judged. */
const lateReason = (used, files) => `not judged: the host does not serve ${used.slice(0, 3).map((f) => `${f} as it is here (${files.get(f).why})`).join(', ')}${used.length > 3 ? ` and ${used.length - 3} more` : ''}${used.some((f) => files.get(f).newer) ? '. Check the page on aem.page meanwhile, never wait for the cache' : ''}`;
let stopped = null; // what a check still has to write when it is stopped

/**
 * What a second look at the live page says. a = reference.mjs assess() of [frozen, now]; gone = missing strings the live
 * page no longer shows. → { action: 'replace' | 'mask' | 'text' | 'same', variable }. Pure.
 */
export function recheckDecision(a, { variable = [], gone = [], height = Infinity } = {}) {
  if (!a.stable) return { action: 'replace', variable: [] };
  const known = (r) => variable.some((k) => r.y >= k.y && r.y + r.h <= k.y + k.h);
  const fresh = a.variable.filter((r) => !known(r));
  if (!fresh.length) return { action: gone.length ? 'text' : 'same', variable };
  const all = [...variable, ...fresh].sort((x, y) => x.y - y.y).reduce((out, r) => {
    const p = out[out.length - 1]; const end = Math.min(height, r.y + r.h);
    if (p && r.y <= p.y + p.h) { p.h = Math.max(p.y + p.h, end) - p.y; p.pct = Math.max(p.pct, r.pct); } else out.push({ y: r.y, h: end - r.y, pct: r.pct });
    return out;
  }, []);
  return { action: 'mask', variable: all };
}

/** Does this recorded failure need a second look at the live page? Sideways scroll and errors are the build's own. Pure. */
export function lookAgain(r) { return !!r && !r.pass && !(r.error && r.pct == null) && (r.pixelPass === false || (r.missing || []).length > 0 || (r.content || []).some((p) => p.kind !== 'smoothing' && !p.noLook) || actionFails(r)); } // a header's fault is looked at again on the page that lists it
const NO_LOOK = 'the live page still needs its second look: check-once.mjs recheck';
/** How often a page was judged after a change of its content or code, the first time included. Pure. */
export const roundsOf = (page) => page.rounds ?? Math.max(0, ...Object.values(page.widths || {}).map((r) => r.fails || 0));
/** The failed rounds of a page at one width after this check. Not one: an error, and a page that did not change. Pure. */
export function roundsUsed(old, now) {
  if (now.pass) return 0; const before = (old || {}).fails || 0; if (now.owed) return before;
  const repaired = old && old.actions && (old.actions.problems || []).length > 0 && now.actions && now.actions.key !== old.actions.key;
  return now.error || (old && !old.pass && !old.owed && old.look && old.look === now.look && !repaired) ? before : before + 1;
}
/**
 * The final check of a page that was changed after all its others: once, with all pages like it, when nothing else of the site is open and all pages are checked (`whole`).
 * aside = the pages that are out of rounds, { slug, last, late, final, changed }; others = every page of the list, { slug, record, refused }. Not open are pages that pass, that
 * wait only for their actions, that a service refuses, and that are out of rounds and not changed since. → { now: of aside, kept: slugs, open: slugs }. Pure.
 */
export function finalChecks({ aside, inWork, whole, others }) {
  const due = aside.filter((a) => a.last && a.late && !a.final && a.changed); if (!due.length) return { now: [], kept: [], open: [] };
  const idle = new Set(aside.filter((a) => (a.last && (a.final || !a.changed)) || due.includes(a)).map((a) => a.slug)); const done = (x) => !!x && !x.pending && Object.keys(x.widths || {}).length > 0 && Object.values(x.widths).every((r) => r.pass || r.owed);
  const open = [...inWork, ...others.filter((p) => !idle.has(p.slug) && !p.refused && !done(p.record) && !inWork.some((w) => w.startsWith(`${p.slug} (`))).map((p) => p.slug)];
  return whole && !open.length ? { now: due, kept: [], open } : { now: [], kept: due.map((a) => a.slug), open };
}
export const FAILED_FINAL = 'failed its final check: it stays open, no further check. List it first in the report';
/** What a check says of the pages whose last or final check it was: rows = { slug, pass, now: judged by this check, page }. → lines. Pure. */
export function finalLines(rows) {
  const l = rows.filter((r) => r.now && r.page); const used = l.filter((r) => !r.pass && r.page.late && !r.page.final && Object.values(r.page.widths || {}).some((x) => !x.pass && (x.fails || 0) >= ROUNDS)); const passed = l.filter((r) => r.pass && r.page.final);
  return [...(used.length ? [`NOW all checks of ${used.map((r) => r.slug).join(', ')} are used but one. Repair everything named below in one go: the check of all pages, without --only, looks at it a final time when nothing else is open. Nothing comes after that one`] : []), ...(passed.length ? [`passed at ${passed.length > 1 ? 'their' : 'its'} final check: ${passed.map((r) => r.slug).join(', ')}. Say so in the report`] : [])];
}
/** The records of all pages of the list: every one passes or has used every check it gets, --again and the late one included; one that was stopped and that nobody judges (no `by`) too. → the slugs that stay open, or null. Pure. */
export function nothingLeft(pages) {
  const over = (p) => p.again && p.late && Object.values(p.widths).some((r) => !r.pass && (r.fails || 0) >= ROUNDS); const passed = (p) => Object.values(p.widths).every((r) => r.pass);
  if (!pages.every((p) => p && !(p.pending && p.by) && Object.keys(p.widths || {}).length && ((!p.pending && passed(p)) || over(p)))) return null; const open = pages.filter(over).map((p) => p.slug); return open.length ? open : null;
}
/**
 * Is this page in work, so that the last check of another one would be spent too early? It failed with rounds left and was changed since, was never
 * judged though it is ready (document and live pictures are here), or another check judges it now. → why, or null. Not one that is out of rounds,
 * whose check was stopped after an earlier verdict (stopped.mjs: any check judges it), that could only not be read, that nobody changed since it failed (a check judges what changed, so no page waits for ever), or that cannot pass
 * because a service refuses our address (`refused`): it is still judged, and keeps its own faults and rounds. Pure.
 */
export function stillInWork({ record, inputs, ready, busy, refused = false }) {
  if (busy) return 'another check judges it now'; const rows = Object.values((record || {}).widths || {});
  if (!rows.length || (record.pending && !roundsOf(record))) return ready ? 'not judged yet' : null; if (record.pending) return null;
  if (rows.some((r) => (r.fails || 0) >= ROUNDS) || !rows.some((r) => !r.pass && !r.owed && r.pct != null)) return null;
  return !refused && inputs && inputs !== record.inputs ? 'failed, changed since' : null;
}
/** The pages with a service that refuses our address, as dynamics-check.mjs measured it: they cannot pass before the owner allows it. → Set of paths. Pure. */
export const refusedPages = (report) => new Set(((report && report.results) || []).filter((r) => r.type === 'outside' && r.owner).flatMap((r) => (r.refused || []).map((x) => pathOf(`http://x${x.page}`))));
const closedText = (l, left = []) => `nothing left that this run may do: every page passes but ${l.join(', ')}, with every check used${left.length ? ` but the final one, for ${left.join(', ')} if repaired since: with all pages, without --only` : ''}. List ${l.length > 1 ? 'them' : 'it'} first in the report and stop${left.length ? '' : ': another check or session cannot change it'}`;
const PICTURE = /^[\d, ]+: (pixel |nothing where the live page shows something at |something the live page does not show at )/;
/**
 * The causes of a page (pageRow's reasons) as one text for whoever repairs it: first each that is no picture, in its own words (a film, an action, a link, a text),
 * for three lists of spots hide them; then at which widths the pictures differ and in how many places. Its ✗ line has the places. Pure.
 */
export function causesOf(reasons) {
  const own = reasons.filter((r) => !PICTURE.test(r)); const at = []; let places = 0;
  for (const r of reasons) if (PICTURE.test(r)) { const [, w, what] = /^([\d, ]+): (.*)$/s.exec(r); if (what.startsWith('pixel ')) at.push(`${w} (${(/[\d.]+%/.exec(what) || ['too much'])[0]})`); else places += (what.match(/ at x -?\d/g) || []).length + Number((/(\d+) more such spots?/.exec(what) || [0, 0])[1]); }
  const pictures = at.length || places ? `the pictures differ${at.length ? ` at ${at.join(', ')}` : ''}${places ? `, ${places} place(s) named` : ''}` : ''; return [...own, pictures && own.length ? `then ${pictures}` : pictures].filter(Boolean).join('; ');
}
/** The options of a check but the pages it takes, as they have to be typed. Pure. */
const restOf = (args) => args.filter((a, i) => a !== 'check' && a !== '--again' && a !== '--only' && args[i - 1] !== '--only').map((a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, "'\\''")}'`));
/** No --eds-host, and the pages are not recorded as delivered: the command with the host the checks before were of. rows = the pages' records. Pure. */
export function hostHint(rows, args, dir) {
  const last = rows.filter((x) => x && x.build).sort((a, b) => String(a.at || '').localeCompare(String(b.at || ''))).pop(); if (!last) return ''; const only = args.indexOf('--only');
  return `. The last check was of ${new URL(last.build).origin}. The whole command: node ${dir}/check-once.mjs ${[...(args.includes('--again') ? ['--again'] : []), ...(only >= 0 ? ['--only', args[only + 1]] : []), ...restOf(args)].join(' ')} --eds-host ${new URL(last.build).origin}`;
}
/**
 * Pages that were changed since their last failed round and that a check without --again leaves out: it says so before it measures anything, with the whole command.
 * rows = the pages that are out of rounds, { slug, last: its --again is used, changed, home }; inWork = the pages that --again waits for, all but the home page's. → line | null. Pure.
 */
export function asideLine({ rows, inWork, args, dir, pid }) {
  const l = rows.filter((a) => a.changed && !a.last); const now = l.filter((a) => a.home || !inWork.length).map((a) => a.slug); if (!now.length) return null;
  const rest = restOf(args); const beside = now.length === 1 && l.find((a) => a.slug === now[0]).home;
  return `NOW: ${now.length} repaired page(s) NOT judged by this check: ${now.join(', ')}. Changed since ${ROUNDS} failed rounds: only --again judges ${now.length > 1 ? 'them' : 'it'}, once. When every cause is repaired and published, ${beside ? 'beside this check' : `not beside this check: stop it (kill ${pid}) or wait for its end, then`}: node ${dir}/run-bg.mjs start --name again-${now[0].slice(0, 24)} --slots 9 -- node ${dir}/check-once.mjs --again --only ${now.join(',')}${rest.length ? ` ${rest.join(' ')}` : ''}`;
}
/** Its files changed since it failed, nobody checks it, and this check goes on: the whole command, ready to use. args = those of this check. Pure. */
export function repairedLine({ slug, fails, again, args, dir }) {
  const rest = restOf(args);
  return `NOW: the home page's files changed since it failed. When its repair is published, do not wait for the end of this check: node ${dir}/run-bg.mjs start --name home-after-${fails}${again ? '-again' : ''} --slots 9 -- node ${dir}/check-once.mjs --only ${slug}${fails >= ROUNDS && !again ? ' --again' : ''}${rest.length ? ` ${rest.join(' ')}` : ''}`;
}
/**
 * Said as soon as the home page failed while this check still has other pages to judge: it does not wait for them, and run-bg.mjs ends its wait at
 * such a line. After its last round it names --again, which the home page gets as soon as it was changed, and after that the one more check it gets at
 * once (`early`). Not where that is used too, where it could
 * not be judged, or only owes its actions. → a line, or null. Pure.
 */
export function homeAgain({ slug, row, fails, again, early = false, left }) {
  const last = fails >= ROUNDS; if (!left || row.pass || row.owed || row.error || (last && again && early)) return null;
  return `NOW: the home page failed${last ? `, its ${ROUNDS} rounds ${again ? 'and --again ' : ''}are used` : ''}, ${left} other page(s) are still being judged. Repair it first, all its causes, publish it, and check it beside this check, which goes on: run-bg.mjs start --slots 9 … --only ${slug}${onceMore(last, again)}. ${causesOf(row.reasons)}`;
}
/**
 * The same as soon as the frozen picture and a second look at the live page agree, while it is looked at further for another layout. widths = its record,
 * `more` = the widths looked at further, `moved` = those that are measured again. → a line, or null where it has no check left. Pure.
 */
export function homeTold({ slug, widths, more, moved, again, early = false }) {
  const bad = Object.fromEntries(Object.entries(widths).filter(([w, r]) => !r.pass && !r.owed && !moved.includes(Number(w)))); const last = Math.max(0, ...Object.values(bad).map((r) => r.counts ?? r.fails ?? 0)) >= ROUNDS; if (last && again && early) return null;
  return `NOW: the home page fails and the live page still looks as it did: begin the repair now, all its causes, publish it and check it by itself: --only ${slug}${onceMore(last, again)}. ${causesOf(pageRow({ slug, widths: bad }).reasons)}. ${moved.length ? `Not ${moved.join(', ')}: measured again. ` : ''}The live page is looked at up to ${MORE_LOOKS} more times at ${more.join(', ')}, for some pages come in two layouts: is ours like the other one, a line NOW takes this back. A new check of it ends these looks, and this round counts as failed`;
}
export const takenBack = (slug, w) => `NOW: taken back for ${slug} at ${w}: the live page looks different there on some loads. It is measured again against that, leave what was named for ${w} alone until this check says more`;
/** A failure that waited for looks at the live page (`counts` = its failed rounds with this one), once it stands; and once it does not. Pure. */
export const uncounted = ({ counts, said, ...r }) => r;
export const counted = (r) => ({ ...uncounted(r), ...(r.counts ? { fails: r.counts } : {}) });
const onceMore = (last, again) => (!last ? '' : again ? ': it gets one more check at once, this once only' : ' --again, once');
/** The last line of a check whose home page failed: it is repaired and checked by itself, before anything else is. → a line, or null when it has no check left. Pure. */
export function homeNext({ slug, row, fails, again, early = false }) {
  const last = fails >= ROUNDS; if (row.pass || row.owed || row.error || (last && again && early)) return null;
  return `NEXT: the home page. Repair all its causes in one go: ${causesOf(row.reasons)}. Then publish it and check it alone (--only ${slug}${onceMore(last, again)}), before you build or check anything else`;
}
/** Said once most pages pass: what a late change to shared code costs. → a line, or null. Pure. */
export const dueAgain = (pass, of) => (pass > 1 && pass * 2 > of ? `a change to shared code now makes the ${pass} pages that pass due again: collect all such changes first, publish them together, check once` : null);
/** The page type to build next: of those without a page the one with the most pages. rows = state.json's pages; built = slugs with a document. → { type, pages, first } or null. Pure. */
export function nextType(rows, built) {
  const by = new Map(); for (const p of rows || []) if (p && p.slug && p.url && p.type && !p.duplicateOf) by.set(p.type, [...(by.get(p.type) || []), p.slug]);
  const open = [...by].filter(([, slugs]) => !slugs.some((s) => built.includes(s))).sort((a, b) => b[1].length - a[1].length); return open.length ? { type: open[0][0], pages: open[0][1].length, first: open[0][1][0] } : null;
}
/** Its line, the first of a check that judges the home page again: run-bg.mjs ends its wait at it. Pure. */
export const meanwhileLine = ({ type, pages, first }) => `NOW: do not wait for this check. Build the next page type meanwhile: ${type} (${pages} page${pages > 1 ? 's' : ''}, the first is ${first}). Its own blocks and documents only: shared styles, shared blocks, header and footer stay as they are until this check has ended, it judges them. What it then names on the home page comes first`;
export const byHandLine = 'NOW: this check judges a page of every type. While it runs, compare by hand what no check sees, on one page of each type at 1440 and 360: what the pointer and the keyboard focus change, links that open a new tab (at 1440 page-file.mjs off names it), swipes, forms and dialogs (look at them, never send). One list, repaired together with what this check names. Enter what you compared before you repair it (by-hand.mjs --did, see its --help): every later check then names only what is left';
/** The run's own scripts that start a browser past openBrowser (own-script.mjs): said at every check while there is one. */
const ownBrowsers = async () => { const { doorLines, pastTheDoor } = await import(new URL('own-script.mjs', (['../../stardust/scripts/browser.mjs', '../stardust/browser.mjs'].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u))).href).href); return doorLines(pastTheDoor()); };
/** blocks-check.mjs beside the first check of every type: a block that is not planned or not used is repaired with the other faults, not after the last check. → REPAIR lines */
const blockRepairs = () => { try { return JSON.parse(spawnSync(process.execPath, [join(HERE, 'blocks-check.mjs'), '--json'], { encoding: 'utf8', timeout: 60000 }).stdout).problems.map((p) => `REPAIR blocks, ${p.kind}: ${p.what}`); } catch { return []; } }; // spec/ is not copied: close-run says it
/** Two checks in a row may name the same page types: one that nobody builds was given up. */
const UNBUILT_TIMES = 2;
/**
 * Page types without a page yet, when a page fails: what the first pages fail for is mostly shared code, so all types are built before it is repaired.
 * rows = state.json's pages; built = slugs with a document or a delivery; before = what the last check said, { types, times }. → { types, times, line }. Pure.
 */
export function unbuiltTypes(rows, built, before = null) {
  const by = new Map(); for (const p of rows || []) if (p && p.slug && p.url && p.type && !p.duplicateOf) by.set(p.type, [...(by.get(p.type) || []), p.slug]);
  const open = [...by].filter(([, slugs]) => !slugs.some((x) => built.includes(x))); const types = open.map(([t]) => t).sort(); const times = before && String(before.types) === String(types) ? before.times + 1 : 1;
  return { types, times, line: types.length && types.length < by.size && times <= UNBUILT_TIMES ? `${types.length} page type(s) have no page on aem.page yet (${some(open.map(([t, slugs]) => (slugs.includes(t) ? t : `${t}: ${slugs[0]}`)))}): build and publish them before you repair what follows, unless a helper is on them. One check then judges all` : null };
}
/** Why a reference cannot judge a page, or null. Pure. */
export function badReference(base) {
  if (!base) return null;
  if (base.stable === false) return `the live reference was frozen although the page was unstable: delete its baseline.json and start ${FREEZE_JOB}`;
  return (base.variableShare || 0) > MASK_MAX ? `${base.variableShare} % of the live page is masked, more than ${MASK_MAX} %: list it for the owner` : null;
}
/** The live page's pictures at every width, for photoProblems. */
function liveWidths(o, slug) {
  return [...new Set([...WIDTHS, ...o.widths].map(Number))].map((x) => referenceOf(o, slug, x)).filter(Boolean).map(({ dir }) => { const s = readJson(join(dir, 'live-snapshot.json')); return s && s.elements && { pictures: livePictures(s, savedLists(slug)), png: () => { try { const b = readFileSync(picture(join(dir, 'baseline.png'))); return readPng(b) || createRequire(import.meta.url)('pngjs').PNG.sync.read(b); } catch { return null; } } }; }).filter(Boolean);
}
/**
 * The pictures of a large site's live pages lie on the git server, small (live-pictures.mjs, picture-store.mjs): written once a page has all its widths, and again when a check has changed a reference. The PNGs are there while the
 * page is checked and as long as it fails. The home page keeps them, whose menus the others share, and so does a page with an archetype folder of its own.
 */
const PICTURES = join(HERE, 'live-pictures.mjs'); const OPEN_MAX = 100; // failing pages whose PNGs stay; the page that was judged longest ago goes first
/** How many pages the site has (lib/large.mjs): state.json may name only the first part of them yet. */
const sizeOf = (o) => siteSize(((readJson(o.state) || {}).pages || []).filter((p) => p && p.url && !p.duplicateOf).length);
let large = false; const isLarge = (o) => { large ||= o.stage !== 'prototype' && sizeOf(o) > LARGE; return large; }; // asked again while it is not: the list can become known while this process runs
const picturesOf = (o, slug) => [...o.widths.map((w) => (referenceOf(o, slug, w) || {}).dir).filter(Boolean), seenFile(outDir(o), slug)];
let keptNot = false; let packing = Promise.resolve(); // one page at a time: it is work for the processor
let packs = false; let room = false; // once per process
async function keepSmall(o, slug, drop = true) {
  if (!isLarge(o)) return; const what = picturesOf(o, slug).filter(loose); if (!what.length) return;
  if (!packs) { packs = true; keepPacks(); } const full = !room && roomLine(); if (full) { room = true; console.log(`NOW: ${full}`); }
  const stays = !drop || pathOf(((readJson(o.state) || {}).pages || []).find((p) => p && p.slug === slug)?.url || '') === homeOf(readJson(o.state)) || what.some((d) => basename(dirname(d)) === 'gates');
  const r = await (packing = packing.then(() => run('node', ['--expose-gc', PICTURES, 'keep', ...(stays ? [] : ['--drop']), ...what]))); if (r.code && !keptNot) { keptNot = true; console.log(`NOW: ${last(r.err) || `live-pictures: exit ${r.code}`}. They are on this machine alone: on another one these pages would be loaded again`); }
}
/** On a large site: the small pictures go to the server, beside everything else (picture-store.mjs); `end` = the last call of this process: what is due goes now, and all of it when no page was named. */
let sending = Promise.resolve(); let sentNot = false; function sendSmall(o, end = false) {
  if (o.cmd === 'detail' || !isLarge(o)) return Promise.resolve(); const go = () => send({ due: end, all: end && !o.only }).then((r) => { if (r && r.why && !sentNot) { sentNot = true; console.log(`NOW: the small live pictures did not get to the git server: ${r.why}. They are on this disk and are sent again later; if this machine is lost before, their pages are loaded from the live site again`); } }, () => {});
  sending = end ? sending.then(go) : go(); return sending;
}
/** On a new machine: the captures that the last one had sent and not committed are here again, before anything is loaded (recover). */
async function fromServer(o) {
  if (!isLarge(o)) return; const n = await recover({ say: console.log }).catch((e) => { console.log(`NOW: the git server could not be asked for live pictures of this site: ${e.message}`); return 0; }); if (n) console.log(`${n} group(s) of live pictures were on the git server and in no list here: their lists and records are written. Commit stardust/`);
}
/** And a line when the records of many pages, or old ones, are on this machine alone (records-safe.mjs). */
const tellUnsafe = async (o) => { if (!isLarge(o)) return; sendSmall(o); await remind(); };
/** Once: the pages that were here before this freeze, or before the site was known to be large, get their small copies now, not at the end of a day: till then they are on this machine alone. */
let earlier = false; async function keepEarlier(o, order) {
  if (earlier || !isLarge(o)) return; earlier = true; for (const p of order) { const { running, held } = freezeSays(); if (!(running && held[p.slug])) await keepSmall(o, p.slug); } // eslint-disable-line no-await-in-loop
}
const openSmall = async (o, slug, w) => { const d = isLarge(o) && (referenceOf(o, slug, w) || {}).dir; if (!d || !packed(d)) return; const r = await run('node', ['--expose-gc', PICTURES, 'open', d]); if (r.code) console.log(`${slug} ${w}: ${last(r.err) || `live-pictures: exit ${r.code}`}`); };
/** Before a check: the PNGs of pages that failed long ago go, so that the disk never holds those of all. */
async function closeOld(o, mine) {
  if (!isLarge(o)) return; const open = ((readJson(o.state) || {}).pages || []).filter((p) => p && p.slug && p.url && !mine.has(p.slug) && picturesOf(o, p.slug).some(loose)).map((p) => ({ slug: p.slug, at: (readJson(join(outDir(o), 'pages', `${p.slug}.json`)) || {}).at })).filter((x) => x.at).sort((a, b) => (a.at < b.at ? 1 : -1));
  for (const { slug } of open.slice(OPEN_MAX)) await keepSmall(o, slug); // eslint-disable-line no-await-in-loop
}
/** The page's reference at one width: { dir, base, pending, picturesOnly } — pending = one capture, never looked at again; picturesOnly = looked at again, its actions not. */
function referenceOf(o, slug, w) {
  const dir = referenceDirs(o, slug, w).find((d) => existsSync(join(d, 'baseline.json')) && hasPicture(join(d, 'baseline.png')));
  const base = dir && readJson(join(dir, 'baseline.json'));
  const all = dir && readJson(join(dir, 'rechecks.json')); const looks = all && all.filter((x) => !x.kept); const last1 = looks && looks[looks.length - 1]; // a kept load is no look
  return base ? { dir, base, pending: base.captures === 1 && !(looks && looks.length), picturesOnly: !!looks && looks.length > 0 && looks.every((x) => x.actions === false),
    once: looks && looks.length < LOOKS_MAX && last1 && last1.differs ? last1.round ?? 0 : null, states: statesOf(dir) } : null;
}
const actionFails = (r) => (((r || {}).actions || {}).problems || []).some((p) => !p.on && !p.time); // a look at the live page tells nothing about our time
/** Has this failure still to wait for a look at the live page? One for its picture and texts; one with the actions, when an action fails and no look had them. */
export function needsLook(ref, r) { return !!ref && (ref.pending || (ref.picturesOnly && actionFails(r))); }
/** One more in a later round, where the first look showed another state than the frozen picture: the page may have two (other-state.mjs). */
export const oneMore = (ref, round) => !!ref && Number.isFinite(ref.once) && round > ref.once;
const mayHelp = (ref, r, round) => needsLook(ref, r) || oneMore(ref, round) || (!!ref && (ref.states || []).length > 0);
const lockOf = (out) => join(out, 'recheck.lock');
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
/** Is another process replacing references? A stopped one leaves its lock, and its number may be another program's by now. */
const looksOf = (out) => { const l = readJson(lockOf(out)); return !!l && l.pid !== process.pid && alive(l.pid) && Date.now() - (l.at || 0) <= 120000; };
/** A recheck in the background is replacing references: measure after it, not during it. */
async function waitForLooks(out) {
  let told = false;
  for (;;) {
    if (!looksOf(out)) return;
    if (!told) { console.log('waiting for the recheck in the background'); told = true; }
    await new Promise((r) => { setTimeout(r, 1000); });
  }
}
/** The second look of every page × width that failed against a single capture. Two at once: the live site is visited slowly. */
function looksDue(o) {
  const dir = join(outDir(o), 'pages'); if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => readJson(join(dir, f))).filter((p) => p && (!o.only || o.only.includes(p.slug)))
    .flatMap((p) => Object.entries(p.widths || {}).filter(([w, r]) => o.widths.includes(Number(w)) && lookAgain(r) && (needsLook(referenceOf(o, p.slug, w), r) || oneMore(referenceOf(o, p.slug, w), roundsOf(p)))).map(([w]) => ({ slug: p.slug, width: Number(w) })));
}
let holds = 0; let beat = null;
/** Tells other checks of the project that references may change, until the function it returns is called. */
function holdLooks(out) {
  const mark = () => writeJson(lockOf(out), { pid: process.pid, at: Date.now() }); holds += 1; if (holds === 1) { mark(); beat = setInterval(mark, 20000); }
  return () => { holds -= 1; if (!holds) { clearInterval(beat); rmSync(lockOf(out), { force: true }); } };
}
/** One second look. → has the live page changed? */
async function look(o) { try { return await recheck(o) === 0; } catch (e) { if (!e.message) return null; console.log(`recheck ${e.message}`); return false; } } // null: not asked for
/** Pages for which the live server gave another site's page when they were looked at again: no width of them is asked for once more in this check. slug → that site's host */
const elsewhere = new Map();
async function secondLooks(o) {
  const due = looksDue(o); if (!due.length) return 0; const release = holdLooks(outDir(o)); let changed = 0; let asked = 0;
  try { await pool(due, Math.min(LIVE_LOADS, o.browsers), async (d) => { const x = await look({ ...o, ...d }); if (x !== null) asked += 1; if (x) changed += 1; }); } finally { release(); }
  console.log(`recheck: ${asked} page × width looked at again, the live page had changed on ${changed}`);
  return due.length;
}

/** Of what a check reproached ours with (missing texts, words, links): what another load of the live page does not show either. → [text] */
function notAsked(r, base, snap) {
  const seen = (((snap || {}).probes || {}).contentPresence || {}).inv?.items || null; const items = seen && whole(seen, snap.dom);
  const visible = items ? haystack(items.filter((x) => x.state === 'visible').map((x) => x.text).join('\n')) : null;
  const fresh = ((((snap || {}).probes || {}).contentDiff || [])[0] || { roots: {} }).roots['P:body'];
  const said = fresh ? whole(fresh.items, snap.dom) : [];
  const still = (p) => (p.bare ? asksStill(linksOf(snap.dom), p.text, (h) => (linkKey(h, base.url, [new URL(base.url).host]) || '/') === p.live) : p.kind === 'link' ? fresh.items.some((i) => squash(i.text) === squash(p.text) && linkKey(i.href, base.url, [new URL(base.url).host]) === (p.live === '/' ? '' : p.live)) : p.kind === 'words' ? said.some((i) => squash(i.text) === squash(p.text)) : true);
  return visible ? [...(r.missing || []).filter((m) => !shows(visible, m.text)), ...(fresh ? (r.content || []).filter((p) => !still(p)) : [])].map((m) => m.text) : [];
}
/**
 * Is ours right against another load of the live page: the last picture of the check by the gate's own comparison and limits, with no mask, and
 * every text, link and other thing it was reproached with not asked for by that load? The check says so once more afterwards, with that load's record.
 */
async function rightAgainst(o, r, base, state) {
  const w = o.width; const ours = join(tableDir(o, w), o.slug, 'eds.png'); const snap = readJson(join(state, 'live-snapshot.json')); if (!existsSync(ours) || !snap || (readJson(join(state, 'baseline.json')) || {}).stable === false) return false;
  const asked = [...(r.missing || []), ...(r.content || []).filter((p) => !p.noLook && p.kind !== 'photo')]; if (notAsked(r, base, snap).length < asked.length) return false; // noLook: no load of the live page says anything about it
  const gateAll = await import(pathToFileURL(join(HERE, 'gate-all.mjs')).href); const { COMPARES, room, withBrowser: place } = await import('./run-queue.mjs'); const { realDeps } = await import(pathToFileURL(join(HERE, 'reference.mjs')).href); const need = gateAll.compareBytes([picture(join(state, 'baseline.png')), ours].map(realDeps.size)); const out = join(state, 'ours-diff.png'); let px = null;
  await place(async () => { const c = await run('node', [join(HERE, 'pixel-compare.mjs'), join(state, 'baseline.png'), ours, '--out', out, '--threshold', String(o.threshold), '--offset-max', 'published', '--json', '--timeout', '300', '--tint', String(TINT), '--spots', '--no-pass-picture', ...(existsSync(gateAll.readOf(ours)) ? ['--drawings', join(state, 'live-snapshot.json'), gateAll.readOf(ours)] : [])]); try { px = JSON.parse(c.out); } catch { px = null; } }, { dir: COMPARES, slots: 2, takes: need > gateAll.COMPARE_LARGE ? 2 : 1, fits: () => { const free = room(); return free === null || free > need; } });
  rmSync(out, { force: true }); return !!px && !px.error && gateAll.verdict({ pixel: px }, { threshold: o.threshold, heightTol: HEIGHT_TOL, clipOn: false, contentOn: false }).pixelOnlyPass && !photoProblems(px.recoloured || [], liveWidths(o, o.slug)).length;
}

async function recheck(o) {
  const w = o.width; const out = outDir(o); const page = readJson(join(out, 'pages', `${o.slug}.json`)); const r = page && page.widths[w];
  if (!r) throw new Error(`no check recorded for ${o.slug} at ${w}`);
  if (r.pass || r.owed) throw new Error(`${o.slug} ${w} passes: nothing to recheck`);
  const ref = referenceOf(o, o.slug, w);
  if (!ref) throw new Error(`no live reference for ${o.slug} at ${w}: check-once.mjs freeze --only ${o.slug}`);
  const R = await import(pathToFileURL(join(HERE, 'reference.mjs')).href);
  const { dir, base } = ref; const log = readJson(join(dir, 'rechecks.json'), []); const visits = log.filter((x) => !x.kept); const compare2 = R.realDeps.compare; const round = roundsOf(page);
  const clear = () => { const t = join(tableDir(o, w), o.slug); for (const n of ['origin.png', 'origin.json', 'origin.capture.json', 'pixel.json', 'eds.png', 'eds.json', 'eds.capture.json', 'eds.read.json', 'diff.png', FAILING]) rmSync(join(t, n), { force: true }); };
  // a load that is here already, first: it costs the live site nothing
  for (const state of ref.states) if (await rightAgainst(o, r, base, state)) {
    const d = swap(dir, state, compare2); writeJson(join(dir, 'rechecks.json'), [...log, { at: new Date().toISOString(), action: 'state', kept: true, round, other: d }]); clear(); logStep(o, 'other state', { slug: o.slug, width: w, kept: true });
    console.log(`${o.slug} ${w}: ${stateText(d)}. Ours is right against that one, whole: it is the reference now`); return 0;
  }
  if (o.visit === false) return 2;
  if (visits.length >= LOOKS_MAX && !visits.some((x) => x.action === 'replace')) { console.log(`${o.slug} ${w}: the live page was looked at ${visits.length} times already, and ours is right against no load of it: the difference is in the build, fix it`); return 2; }
  const now = join(dir, 'recheck'); const third = join(dir, 'recheck-3'); const next = join(dir, 'recheck-more'); const drop = () => [now, third, next].forEach((x) => rmSync(x, { recursive: true, force: true }));
  const f = base.flags || {}; const flags = [...(f.consent ? ['--consent', f.consent] : []), ...(f.dismiss ? ['--dismiss', f.dismiss] : []), ...(f.noDismiss ? ['--no-dismiss'] : []), ...(f.headed ? ['--headed'] : []), '--locale', f.locale || 'en-US', '--hold-timers', ...(base.waits ? ['--when-still'] : []), ...((base.timers || {}).turns ? ['--hold-first', join(dir, 'baseline.json')] : [])]; // taken the same way as the frozen one
  // using every action again takes as long as the picture: only where one of ours fails, and for a page that becomes the new reference
  // The menus of a header that another page has as well are not used again, as in the first look: only where ours of this page's header are what fails.
  const headerFails = ((r.actions || {}).problems || []).some((p) => p.header && !p.time); const useAll = ['--actions', ...(headerFails ? [] : ['--menus', join(GATES, 'menus'), '--page', o.slug])];
  let acts = ACTION_WIDTHS.includes(w) && actionFails(r); const second = join(dir, 'actions-2'); const keep = (from) => { if (actionRecord(join(from, 'actions'))) { rmSync(second, { recursive: true, force: true }); renameSync(join(from, 'actions'), second); } };
  // at the hour of the frozen picture: whether the page has changed is asked, and the hour is no change. A page that does not come up properly with an
  // older clock is looked at with the time of now, and that is said
  let clock = clockArg(base.clock); const honest = (why) => { clock = null; logStep(o, 'older clock', { slug: o.slug, width: w, why }); console.log(`${o.slug} ${w}: with the clock of the frozen picture (${base.clock.at}) the live page ${why}: looked at again with the time of now`); };
  const own = await ownPage(); const hostIn = (d) => { const s = frozenSays(own, d); return (s && own.otherHost(s, base.url)) || null; }; const before = hostIn(dir); const what = { step: 'second look', slug: o.slug, width: w };
  const capture = async (into, extra = [], over = null) => { // → false when `over` ended it, in the queue or while it loads
    if (elsewhere.has(o.slug)) { drop(); throw new Error(''); } // said already, once for the page
    rmSync(into, { recursive: true, force: true }); mkdirSync(into, { recursive: true }); const used = clock; let is = null; const line = { ...what };
    let place = false; const load = async () => {
      place = true; if ((over && over()) || elsewhere.has(o.slug)) { line.failed = 'not needed any more'; return { code: 1 }; } const got = await run('node', [join(HERE, 'reference.mjs'), 'freeze', base.url, into, '--width', String(w), '--captures', '1', ...flags, ...(used ? ['--clock', used] : []), ...extra], { over }); // why a look gave nothing goes into the log, with the title of what came
      const host = hostIn(into); if (host && host !== before) is = host; const { title } = frozenSays(own, into) || {}; if (is) line.other = is; else if (got.code !== 0) line.failed = (last(got.err) || last(got.out) || 'ended').slice(0, 300); if ((is || got.code !== 0) && title) line.title = title.slice(0, 120); return got;
    };
    const c = await browseLive(o, line, load, base.url, over && (() => !place && over())); if (over && over()) return false;
    if (is) { const first = !elsewhere.has(o.slug); elsewhere.set(o.slug, is); drop(); throw new Error(first ? `${o.slug}: the live server answers ${base.url} with a page of ${is}: this says nothing about ours. Not looked at again in this check; the page stays failed` : ''); }
    if (c.code !== 0 && elsewhere.has(o.slug)) { drop(); throw new Error(''); }
    const why = used && (c.code !== 0 ? 'could not be captured' : poorer(dir, into)); if (why) { honest(why); return capture(into, extra, over); }
    if (c.code !== 0) { drop(); throw new Error(`${o.slug} ${w}: the live page could not be captured again: ${last(c.out) || last(c.err)}`); }
    return true;
  };
  const compare = (x, y) => R.assess([picture(join(x, 'baseline.png')), picture(join(y, 'baseline.png'))], { ...R.DEFAULTS }, R.realDeps, { diffDir: now });
  await capture(now, acts ? useAll : []);
  keep(now);
  const a = compare(dir, now);
  const gone = notAsked(r, base, readJson(join(now, 'live-snapshot.json')));
  const d = recheckDecision(a, { variable: base.variable || [], gone, height: a.height });
  // a note that opened on this load only is closed on ours from now on as well
  const later = readJson(join(now, 'baseline.json')) || {}; if (later.popups && !base.popups) base.popups = later.popups;
  const closed = base.closedNotes && later.closedNotes; const more = (closed || []).filter((n) => !base.closedNotes.includes(n));
  if (more.length) base.closedNotes = [...base.closedNotes, ...more];
  if (d.action === 'replace') { // the two disagree: a third capture says which one is the page
    const late = ACTION_WIDTHS.includes(w) && !acts; await capture(third, late ? useAll : []);
    if (!compare(now, third).stable) {
      const old = compare(dir, third).stable; drop();
      if (!old) throw new Error(`${o.slug} ${w}: three captures of the live page, three different pages: list it for the owner`);
      Object.assign(d, { action: 'same', variable: base.variable || [] }); gone.length = 0;
    } else if (log.filter((x) => x.action === 'replace').length >= REPLACE_MAX) { drop(); throw new Error(`${o.slug} ${w}: the live page changed ${REPLACE_MAX + 1} times during this migration: list it for the owner`); }
    if (d.action === 'replace' && late) { keep(third); acts = true; }
  }
  // Some live pages load in one of two layouts, at one width only (rows 30 px tighter, by chance): two looks that agree do not rule that
  // out. When the height is what fails, up to MORE_LOOKS more; one that has the build's height is a page visitors get. Not where it is wrong at
  // EVERYWHERE widths or more: that is the build, and each width had its second look
  const wrong = (row, b) => row.heightDelta != null && !!b && Math.abs(row.heightDelta) > HEIGHT_TOL * b.height; const everywhere = Object.entries(page.widths).filter(([k, x]) => wrong(x, (referenceOf(o, o.slug, k) || {}).base)).length >= EVERYWHERE;
  if (d.action === 'same' && wrong(r, base) && !everywhere) {
    const built = base.height - r.heightDelta; // heightDelta = live - build
    if (o.agreed) o.agreed();
    for (let i = 0; i < MORE_LOOKS && d.action === 'same'; i += 1) {
      if (!await capture(next, [], o.over)) break; rmSync(now, { recursive: true, force: true }); renameSync(next, now); const h = (readJson(join(now, 'baseline.json')) || {}).height; a.heights.push(h);
      if (Math.abs(h - built) <= HEIGHT_TOL * h && Math.abs(h - base.height) > HEIGHT_TOL * h && isState(own, base.url, dir, now)) { d.action = 'state'; gone.length = 0; }
    }
  }
  // another state of the page than the frozen one: kept, and ours may be right against it, whole
  const differs = d.action !== 'replace' && isState(own, base.url, dir, now) && keepState(dir, now, compare2); let other = null;
  if (differs && d.action !== 'state' && await rightAgainst(o, r, base, now)) { d.action = 'state'; gone.length = 0; }
  if (d.action === 'state') { const kept = statesOf(dir).find((x) => (readJson(join(x, 'baseline.json')) || {}).capturedAt === (readJson(join(now, 'baseline.json')) || {}).capturedAt); if (kept) other = swap(dir, kept, compare2); }
  if (d.action === 'replace') forget(dir);
  if (d.action === 'replace' || (d.action === 'state' && !other)) for (const n of ['baseline.png', 'baseline.json', 'live-snapshot.json']) { if (existsSync(join(now, n))) copyFileSync(join(now, n), join(dir, n)); }
  if (d.action === 'replace' && existsSync(second)) { rmSync(join(dir, 'actions'), { recursive: true, force: true }); renameSync(second, join(dir, 'actions')); }
  const share = Math.round((10000 * d.variable.reduce((n, x) => n + x.h, 0)) / a.height) / 100;
  if (d.action === 'mask' && share > MASK_MAX && differs) { d.action = 'other'; gone.length = 0; } // two states, and ours is neither: nothing is masked or let through, and the look counts
  if (d.action === 'mask' && share > MASK_MAX) { drop(); throw new Error(`${o.slug} ${w}: ${share} % of the live page varies by itself, too much to compare: list it for the owner`); }
  if (d.action === 'mask') writeJson(join(dir, 'baseline.json'), { ...base, variable: d.variable, maskArg: R.maskArg(d.variable), noiseFloor: Math.max(base.noiseFloor || 0, a.noiseFloor), variableShare: share });
  if (more.length && ['same', 'text'].includes(d.action)) { writeJson(join(dir, 'baseline.json'), base); if (d.action === 'same') d.action = 'note'; }
  if (gone.length && !['replace', 'state'].includes(d.action)) { const t = join(out, 'text-allow.json'); const v = readJson(t, {}); v[o.slug] = [...(v[o.slug] || []), ...gone.map((text) => ({ text, reason: 'the live page no longer shows it', width: w, at: new Date().toISOString() }))]; writeJson(t, v); }
  writeJson(join(dir, 'rechecks.json'), [...log, { at: new Date().toISOString(), action: d.action, livePct: a.noiseFloor, heights: a.heights, masked: d.action === 'mask' ? d.variable : [], gone, actions: acts, round, differs: !!differs, ...(other ? { other } : {}) }]);
  drop();
  if (d.action === 'other') { console.log(`${o.slug} ${w}: the live page loads in more than one state (${share} % of its rows differ), and ours is right against neither, whole. The difference is in the build: fix it`); return 2; }
  if (d.action === 'same') { console.log(`${o.slug} ${w}: the live page has not changed (${a.noiseFloor.toFixed(2)} %, height ${a.heights.join(' and ')}). The difference is in the build${page.final ? '' : ': fix it'}${((r.actions || {}).problems || []).length ? '. Its actions count where both looks at the live page say the same' : ''}`); return 2; }
  clear(); // the pictures taken from the old reference go; check measures the page again
  console.log(`${o.slug} ${w}: ${{ replace: 'the live page has changed: it is the reference now', state: `${stateText(other) || `the live page loads in more than one layout (heights ${a.heights.join(', ')})`}. Ours is right against that one, whole: it is the reference now`, mask: `the live page varies in ${d.variable.length} place(s), masked from now on: rows ${d.variable.map((x) => `${x.y}-${x.y + x.h}`).join(', ')}`, note: `the live page opens a note on some loads ("${(more[0] || '').slice(0, 40)}"): it is closed on both sides from now on`, text: `the live page no longer shows ${gone.length} string(s)` }[d.action]}. Run check --only ${o.slug}`);
  return 0;
}

async function main() {
  const o = parseArgs(process.argv.slice(2)); process.env.STARDUST_ONE_RETRY = '1'; // for all it starts: lib/live-stop.mjs
  if (o.help) { console.log(HELP); return 0; }
  if (o.hint) { // run-bg:deadline-hint
    const gateAll = await import(pathToFileURL(join(HERE, 'gate-all.mjs')).href);
    const state = readJson(o.state); if (!state) return 1;
    const n = o.cmd === 'freeze' ? (state.pages || []).filter((p) => p.url && (!o.only || o.only.includes(p.slug))).length : pagesOf(o, gateAll).pages.length;
    console.log(String(o.cmd !== 'check' ? freezeHintSeconds(n, o.widths.length, o.browsers, o.cmd === 'freeze' ? (await ownPage()).againSeconds() : 0, sizeOf(o)) : hintSeconds(n, o.widths.length, o.browsers, sizeOf(o)))); return 0;
  }
  const pagesHere = o.only ? o.only.length : ((readJson(o.state) || {}).pages || []).filter((p) => p && p.url && !p.duplicateOf).length;
  if (OWN_JOB && (o.cmd === 'freeze' || (o.cmd === 'check' && pagesHere > 1) || (o.cmd === 'recheck' && !o.slug))) { const j = await import(OWN_JOB.href); if (j.notHere(o.cmd)) return j.NOT_STARTED_EXIT; }
  if (o.cmd !== 'detail') await ownPage(); // asked for now, not in the middle of the work
  // all it started ends with it, by its number: a script that only hears SIGTERM opens its next browser, and one whose script is gone works on without end (seen: 21 hours)
  const stop = (signal) => { endAll(familyOf(process.pid)); for (const c of children) c.kill('SIGKILL'); if (stopped) stopped(); log(o, 'end', { stopped: signal }); process.exit({ SIGINT: 130, SIGHUP: 129 }[signal] || 143); };
  for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(s, () => stop(s)); machineLog((line) => log(o, 'machine', line));
  log(o, 'start', { hosts: o.edsHost, only: o.only ? o.only.length : null, stuck: (await import(pathToFileURL(join(HERE, 'reference.mjs')).href)).DEFAULTS.stuck }); // stuck: the seconds a capture may stand still
  if (o.cmd === 'recheck' && !o.slug) { await waitForLooks(outDir(o)); if (!await secondLooks(o)) console.log('recheck: nothing to look at again'); log(o, 'second looks'); log(o, 'end'); return 0; }
  if (o.cmd === 'freeze' || o.cmd === 'check') await fromServer(o);
  try { const c = await { check, freeze, recheck, detail }[o.cmd](o); await sendSmall(o, true); log(o, 'end', { exit: c }); return c; } catch (e) { await sendSmall(o, true); log(o, 'end', { error: last(e.message) }); throw e; }
}

const real = (p) => { try { return realpathSync(p); } catch { return p; } };
if (process.argv[1] && fileURLToPath(import.meta.url) === real(process.argv[1])) {
  main().then((c) => { process.exitCode = c; }, (e) => { console.error(`check-once: ${e.message}${e instanceof Usage ? '\n\n' + HELP : ''}`); process.exitCode = 1; });
}
