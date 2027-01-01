#!/usr/bin/env node
/* eslint-disable no-console, no-restricted-syntax, no-await-in-loop, max-len, object-curly-newline */
/**
 * skills/replica/scripts/close-run.mjs — may this run end, and with which word? Runs the three commands of "done" and judges what they leave.
 *
 * Usage: node close-run.mjs --source <url> --live <https://branch--repo--org.aem.live> [--preview <host>] [--archetypes <slug,…>] [--content content]
 *
 * record-delivery.mjs and blocks-check.mjs run each time. dynamics-check.mjs runs only when its report is not about the documents, code, list of
 * checks and hosts that are here now. No page and no feature passes through this command: what failed stays failed.
 *
 * One of six answers, on the last line, with the numbers:
 *   done              exit 0   nothing is left
 *   owner_needed      exit 3   only the owner can go on: EVERY open line of every page and feature has a cause this script has confirmed:
 *                       refused here       a service the source uses refuses our address (dynamics-check's OWNER), and the page differs only in that
 *                                          service's place
 *                       missing on live    the live page shows a broken picture whose file answers 404 or 410 there, asked twice, and the page differs
 *                                          only in that picture's place
 *   check_cannot_see  exit 4   as owner_needed or done, but for features with `cannotSee: { test, why }` in parity.json: the feature fails its check, your own test
 *                       (`node <test> <origin>`, exit 0) proves that it works, and no check type fits. It stays failed. Or for pages with no
 *                       fault but actions the check had no time for, in two checks in a row: not judged, no round used, each control named
 *   look_once         exit 5   nothing is left but an outside service that takes this machine for a robot, on the source's page too, asked in the same
 *                       session (dynamics-check's LOOK ONCE): nobody's fault, a person presses play once. Beside the two answers above it is only counted
 *                       Or a page that passes with something no check sees, which you built after the live page's script (not-seen.mjs --built)
 *   rounds_used       exit 6   pages fail for reasons that are not the owner's, each with every check used, --again and the late one included; nothing else is
 *                       left and no feature is open. The site is not ready: another session cannot change it either
 *   open              exit 2   something else is left: go on working. Only films that a player refuses to this machine on our page and plays on the source's:
 *                       a fault of ours is not ruled out, so it stays open, but one fixed `blocked` line is printed and ends the run
 * REPAIR lines come before it: what is still ours to repair and fails nothing (a photo that came too small, a widget without a link, data for search engines that only the live page has, a menu that does not say where the visitor is). They change no answer.
 * A line `by hand` says what was compared by hand, what changed since and what nobody has compared (by-hand.mjs). It changes no answer.
 * A line `before <host> points to the new site` comes when something in the build still leads to the old site and has no answer here (old-address.mjs, from the
 * files): it works until the domain moves. It goes into the owner's list as it is. It changes no answer.
 * Lines `for the owner's list` on tags: what starts by itself on the customer's domain, by name and id, or that it is written and switched off (tags-check.mjs). They go into the
 * report as they are, the switched-off one first.
 * One names the font files in fonts/ whose family no text there names, neither a LICENSING.md nor a licence. It changes no answer.
 * Lines `for the report` name pages the live server gives in two versions, or that name another host and are kept with a reason (own-page.mjs, from the crawl and the freeze).
 * One names the code files of which the published host still gives an old copy, and until when, where a feature failed there for it only (dynamics-check).
 * One names the pages that left the live site while the run went on (gone.mjs, stardust/gone.json): they count neither as passed nor as open, the last line has their own number. Where the live
 * site redirects one and the published sheet does not, that is open.
 * One says how often the run opened the live site, and when (live-session.mjs). They change no answer; a page that is not captured because the server answered with a sister site's is open.
 * A line `one person sends it once` comes for each form in another company's frame, whatever the answer is: its fields and its button were seen, nobody has sent it. It
 * goes into the report as it is. It changes no answer: with nothing else open the run ends as done.
 * Lines `not in the feature list` name what the live pages ask of a service and neither parity.json's features nor its `leftOut` name (services.mjs of the dynamics
 * skill, from the capture). The report says what becomes of each. They change no answer.
 * When the features have to be used again it starts as a job of run-bg.mjs: started directly it prints that command, exit 64, no answer (STARDUST_DIRECT=1
 * starts it directly).
 * "Differs only there": both pictures of the check are compared again with that place covered, by the same rule. They have to be here: check the page
 * again when they are not. Exit 1: an error.
 * Prints the first lines of the report: page, width, cause, what the owner has to do; then the line for stardust/status.jsonl.
 * Writes: stardust/dynamics/services.md, stardust/replica/closing.json, and before-the-domain-moves.md beside it.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handNow } from './by-hand.mjs';
import { forClose } from './not-seen.mjs';
import { oldAddresses, oldAddressFile, oldAddressLine, pagesMoved, redirected } from './old-address.mjs';
import { turnRepairs } from './capture-clock.mjs';
import { followRepairs } from './capture-follow.mjs';
import { cardRepairs, overRepairs } from './card-links.mjs';
import { cdnLines, copyLines, leftFiles, leftLine, read as filesSide, recordOrNone, rowsLeft, staysLines } from './site-files.mjs';
import { pictureRepairs, wideRepairs } from './picture-size.mjs';
import { goneLines, goneRows, goneSlugs } from './gone.mjs';
import { refusedLines, refusedRows } from './refused.mjs';
import { readPng, writePng } from './png-fast.mjs';
import { markRepairs } from './menu-mark.mjs';
import { firstRepairs } from './first-picture.mjs';
import { jumpRepairs } from './page-jumps.mjs';
import { dataRepairs } from './search-data.mjs';
await import(new URL('../../stardust/scripts/printed.mjs', import.meta.url)).catch(() => import(new URL('../stardust/printed.mjs', import.meta.url))).then((m) => m.count(import.meta.url), () => {}); // how much this call prints

const HERE = dirname(fileURLToPath(import.meta.url));
const GATES = 'stardust/replica/gates'; const REPORT = 'stardust/qa/dynamics-report.json'; const PARITY = 'stardust/dynamics/parity.json'; const OUT = 'stardust/replica/closing.json'; const MOVE = 'stardust/replica/before-the-domain-moves.md';
/** names = the files in fonts/, text = what its texts say (LICENSING.md, a licence). → the line for the owner on the font files whose family no text there names; '' when each is named. */
export function fontsLine(names, text = '') {
  const plain = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''); const said = plain(text);
  const family = (f) => plain(f.replace(/\.\w+$/, '').replace(/(?:[-_. ]|(?<=[a-z])(?=[A-Z]))(?:thin|extra|ultra|semi|demi|light|book|regular|normal|roman|medium|bold|black|heavy|italic|oblique|variable|var|vf|latin|ext|w?\d+|[0-9a-f]{8,}).*$/i, ''));
  const left = names.filter((f) => /\.(woff2?|[ot]tf)$/i.test(f) && !said.includes(family(f))); if (!left.length) return '';
  return `no text in fonts/ says which licence ${left.slice(0, 20).join(', ')}${left.length > 20 ? ` and ${left.length - 20} more` : ''} ${left.length > 1 ? 'have' : 'has'}: a bought font needs its warning, a free one its licence text (deploy/reference/step-4-fonts.md, principle 2)`;
}
/**
 * The feedback services that live pages asked for and whose boxes were kept away (live-session feedbackBox). pages: [{ path, services, dead: [what controls that do nothing there are called] }] → { report, owner }.
 * A button of the site that only opens such a box did nothing in the record: it is named, and nothing is asked of ours. Pure.
 */
export function feedbackLines(pages) {
  const on = pages.filter((p) => p.services.length); if (!on.length) return { report: [], owner: [] }; const names = [...new Set(on.flatMap((p) => p.services))].sort().join(', '); const dead = on.flatMap((p) => p.dead.map((t) => `"${t}" on ${p.path}`));
  return { report: [`${on.length} live page(s) ask the feedback service ${names}. The survey boxes it lays over a page are no part of the page: they were kept away from the live pictures, texts and actions. How many pages would have shown one is not known${dead.length ? `. ${dead.length} control(s) that name feedback did nothing on the live page without it, so nobody compared what they open: ${dead.slice(0, 8).join('; ')}${dead.length > 8 ? `; and ${dead.length - 8} more` : ''}` : ''}`],
    owner: [`the surveys and feedback boxes of ${names} are not on the new site by themselves: they come back with the customer's own tag of that service`] };
}
/**
 * The pop-ups of outside services that were closed on live pages (baseline.json popups): the customer's own offers, shown by a service, which nobody rebuilds. pages: [{ path, popups: [{ service, says }] }]
 * → a line for the owner for each service and its words, with the pages. Pure.
 */
export function popupLines(pages) {
  const by = new Map(); for (const p of pages) for (const x of p.popups) { const k = `${x.service}\n${x.says}`; by.set(k, new Set([...(by.get(k) || []), p.path])); }
  for (const k of [...by.keys()]) { const [service, says] = k.split('\n'); const named = !says && [...by.keys()].find((n) => n !== k && n.startsWith(`${service}\n`) && [...by.get(k)].every((p) => by.get(n).has(p))); if (named) by.delete(k); } // its words came too late at one width
  return [...by].map(([k, on]) => { const [service, says] = k.split('\n'); const at = [...on].sort(); return `the pop-up of ${service}${says ? ` "${says.slice(0, 80)}${says.length > 80 ? '…' : ''}"` : ''} on ${at.slice(0, 8).join(', ')}${at.length > 8 ? ` and ${at.length - 8} more` : ''} was closed before the live pictures were taken and is not rebuilt: it comes back with the customer's own tag of that service, or it has to be built as a part of the page`; });
}
const FEEDBACK_WORDS = /\b(feedback|survey|umfrage|enquête|encuesta|sondaggio|rückmeldung)\b/i;
/** What the live records say of it, every width of every listed page. */
function feedbackSeen(pages) {
  const all = existsSync(GATES) ? readdirSync(GATES) : []; const wide = all.filter((d) => /^all-\d+$/.test(d));
  return pages.map((p) => {
    const dirs = [...wide.map((d) => join(GATES, d, p.slug)), ...wide.map((d) => join(GATES, `${p.slug}-${d.slice(4)}`))]; const services = [...new Set(dirs.flatMap((d) => readJson(join(d, 'baseline.json'), {}).feedback || []))];
    const walk = (l) => (l || []).flatMap((c) => [c, ...walk(c.inside)]); const dead = services.length ? [...new Set(dirs.flatMap((d) => walk(readJson(join(d, 'actions/record.json'), {}).controls)).filter((c) => c.did && c.did.none && FEEDBACK_WORDS.test(`${c.text || ''} ${c.says || ''}`)).map((c) => (c.text || c.says).slice(0, 60)))] : []; return { path: new URL(p.url).pathname, services, dead, popups: dirs.flatMap((d) => ['baseline.json', 'actions/record.json'].flatMap((f) => readJson(join(d, f), {}).popups || [])) };
  });
}
/** What the run's browser opened of the live site, from live-session.mjs: the site's visitor figures can hold it, and the owner may want to take it out. rows = [{ at, url }]. → a sentence or null. Pure. */
export function visitsLine(rows, source) {
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } }; const own = rows.filter((r) => r && r.at && host(r.url) === host(source)).sort((a, b) => (a.at < b.at ? -1 : 1)); if (!own.length) return null;
  const when = (t) => `${t.slice(0, 10)} ${t.slice(11, 16)}`; return `the live site was opened ${own.length} time${own.length > 1 ? 's' : ''} by this run's browser (${new Set(own.map((r) => r.url)).size} addresses), between ${when(own[0].at)} and ${when(own.at(-1).at)} UTC: its visitor figures can contain these visits`;
}
/** A picture that is broken on the live page and works here is the owner's to decide. This line is the only place that says so. */
const BROKEN_ON_LIVE = { todo: 'put the file back on the live site, or accept that the new page shows the picture' };
const AROUND = 8; // px: a frame or a shadow around the place
const PIXEL = /^(pixel |nothing where the live page shows something at |something the live page does not show at )/;
const readJson = (f, d = null) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };
const other = (skill, f) => [`../../${skill}/scripts/${f}`, `../${skill}/${f}`].map((p) => fileURLToPath(new URL(p, import.meta.url))).find((p) => existsSync(p));

/** The live page as it was frozen: its elements with attributes, box and what they show. */
export function elementsOf(look) {
  const out = []; const { cols = [], rows = [] } = look?.elements || {}; const at = ['x', 'y', 'w', 'h'].map((k) => cols.indexOf(k));
  const walk = (n, parent) => {
    if (!Array.isArray(n)) return; const [tag, attrs, i, ...kids] = n; const row = i >= 0 ? rows[i] : null; const [x, y, w, h] = row ? at.map((k) => row[k]) : [];
    const e = { tag, attrs: attrs || {}, box: row && w > 1 && h > 1 ? { x, y, w, h } : null, shows: look.nodes?.[i] || {}, parent, kids: [] }; if (parent) parent.kids.push(e); out.push(e); kids.forEach((k) => walk(k, e));
  };
  walk(look?.dom, null); return out;
}
const union = (l) => { const b = l.filter(Boolean); if (!b.length) return null; const x = Math.min(...b.map((r) => r.x)); const y = Math.min(...b.map((r) => r.y)); return { x, y, w: Math.max(...b.map((r) => r.x + r.w)) - x, h: Math.max(...b.map((r) => r.y + r.h)) - y }; };
/** The place a picture has on the page: its own box, or the box around it that holds nothing else (the room kept for it). */
function roomOf(e) {
  const holds = (n) => n !== e && ((n.shows.own || '').trim() || ['img', 'video', 'iframe', 'svg', 'canvas'].includes(n.tag)) ? true : n.kids.some(holds);
  let top = e; while (top.parent?.box && top.parent.box.w <= e.box.w + 2 * AROUND && !holds(top.parent)) top = top.parent; return union([e.box, top.box]);
}
const addresses = (attrs) => [attrs.src, ...String(attrs.srcset || '').split(/,\s+/).map((s) => s.trim().split(/\s+/)[0])].filter((u) => u && !u.startsWith('data:'));
/** The broken pictures of a frozen look: [{ place, files, name }]. `html` = the captured page: the look cuts long attributes. */
export function brokenPictures(look, html = '', base = undefined) {
  const tags = html.match(/<picture[\s\S]*?<\/picture>|<img\b[^>]*>/gi) || []; const attr = (t, n) => [...t.matchAll(new RegExp(`\\s${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'gi'))].map((m) => (m[1] ?? m[2]).replaceAll('&amp;', '&'));
  const whole = (u) => { try { return new URL(u, base).href; } catch { return null; } };
  return elementsOf(look).filter((e) => e.tag === 'img' && e.box && e.shows.nat === '0x0').map((e) => {
    const inPage = tags.filter((t) => e.attrs.src && attr(t, 'src').some((u) => whole(u) === whole(e.attrs.src))).flatMap((t) => [...attr(t, 'src'), ...attr(t, 'srcset').flatMap((s) => addresses({ srcset: s }))]);
    const cut = (l) => (String(e.attrs.srcset || '').length >= 500 ? l.slice(0, -1) : l); // its last address is not whole
    const files = [...new Set([...inPage, ...cut(addresses(e.attrs))])].map(whole).filter((u) => /^https?:/.test(u || ''));
    return { place: roomOf(e), files, name: e.attrs.alt || e.attrs.src || 'a picture' };
  });
}
/** The silent films of the live page whose own file was refused: [{ name, place }]. One whose player is refused is no reason: its file goes into the site's own media, and that is ours to do. Pure. */
export function refusedFilms(films, address) {
  const at = (u) => { try { const x = new URL(u); return x.host + x.pathname; } catch { return String(u); } }; return (films || []).filter((f) => f.src && at(f.src) === at(address)).map((f) => ({ name: at(f.src).split('/').pop(), place: f.area ? { x: f.area[0], y: f.area[1], w: f.area[2], h: f.area[3] } : null }));
}
/** What the run says of a file it could not take: `refusedFiles: [{ on, address, status }]` in a feature's `outside`. Without the page, the address and the refusal's status it says nothing. Pure. */
export function filesRefused(features) {
  return (features || []).flatMap((f) => (f.outside || []).flatMap((o) => (o.refusedFiles || []).filter((x) => x.on && /^https?:\/\//.test(x.address || '') && Number(x.status) >= 400).map((x) => ({ page: x.on, address: x.address, status: Number(x.status), allow: o.owner || `ask ${new URL(x.address).host} for the file` }))));
}
/** Where the live page shows what comes from a refused address: one box for each element that names it, or its long id. What lies between two of them is not covered. */
export function placesOfService(look, address) {
  const u = new URL(address); const last = u.pathname.split('/').filter(Boolean).pop() || ''; const id = last.replace(/\.\w{2,5}$/, ''); const long = id.length > 7 && /\d/.test(id) ? id : null; const whole = u.pathname !== '/' ? u.host + u.pathname : null;
  const names = (e) => { const t = JSON.stringify(e.attrs); return !!e.box && ((whole && t.includes(whole)) || (long && t.includes(long))); }; const inside = (e) => e.kids.some((k) => names(k) || inside(k));
  return elementsOf(look).filter((e) => names(e) && !inside(e)).map((e) => e.box); // the innermost: a whole section can name it too
}

/**
 * One failing width. causes: [{ kind: 'refused' | 'missing', places, address?, films?, why }], all confirmed. compare(places) → true when the pictures differ nowhere else, false, or a text why it
 * could not be said. → { open: [lines nothing explains], causes used }. Pure but for compare.
 */
export function explain(r, causes, compare) {
  const open = []; const used = new Set(); const refused = causes.filter((c) => c.kind === 'refused'); let pictures = false;
  if (r.error) open.push(r.error);
  for (const line of r.reasons || []) {
    if (PIXEL.test(line)) { pictures = true; continue; } // eslint-disable-line no-continue
    const item = (r.content || []).find((c) => line.startsWith(`${c.kind}: `) && line.includes(c.text.slice(0, 100)));
    const by = item && refused.find((c) => { const u = new URL(c.address); return (item.kind === 'embed' && item.text.startsWith(u.host + u.pathname)) || (item.kind === 'film' && / does not play here/.test(item.text) && (c.films || []).some((f) => item.text.startsWith(f))); });
    if (by) used.add(by); else if (line !== r.error) open.push(line);
  }
  if (pictures) {
    const with_ = causes.filter((c) => c.places.length); const same = with_.length ? compare(with_.flatMap((c) => c.places)) : false;
    if (same === true) with_.forEach((c) => used.add(c)); else open.push(...r.reasons.filter((l) => PIXEL.test(l)).map((l) => l.slice(0, 160)), ...(typeof same === 'string' ? [same] : []));
  }
  return { open, used: [...used] };
}

/** The word for the run. Pure. */
export function answer({ open = [], owner = [], blind = [], person = [], used = false }) { return open.length ? (used ? 'rounds_used' : 'open') : blind.length ? 'check_cannot_see' : owner.length ? 'owner_needed' : person.length ? 'look_once' : 'done'; }
export const EXIT = { done: 0, open: 2, owner_needed: 3, check_cannot_see: 4, look_once: 5, rounds_used: 6 };

/** The check's own comparison with the places covered in both pictures. */
async function comparer(dir, threshold) {
  const files = ['origin.png', 'eds.png'].map((f) => join(dir, f)); const px = readJson(join(dir, 'pixel.json')); if (!px || !files.every((f) => existsSync(f))) return () => 'its pictures are not here any more: check this page again';
  const { PNG } = createRequire(import.meta.url)('pngjs'); const tmp = mkdtempSync(join(tmpdir(), 'close-')); const images = files.map((f) => { const b = readFileSync(f); return readPng(b) || PNG.sync.read(b); });
  const cover = (img, p) => { const x0 = Math.max(0, Math.floor(p.x - AROUND)); const x1 = Math.min(img.width, Math.ceil(p.x + p.w + AROUND)); for (let y = Math.max(0, Math.floor(p.y - AROUND)); y < Math.min(img.height, p.y + p.h + AROUND); y += 1) img.data.fill(255, (y * img.width + x0) * 4, (y * img.width + x1) * 4); };
  return async (places) => {
    try {
      for (const [i, img] of images.entries()) { places.forEach((p) => cover(img, p)); writeFileSync(join(tmp, `${i}.png`), await writePng(PNG, img)); }
      const args = [join(HERE, 'pixel-compare.mjs'), join(tmp, '0.png'), join(tmp, '1.png'), '--out', join(tmp, 'd.png'), '--threshold', String(threshold), '--offset-max', 'published', '--json', '--timeout', '300', '--tint', '2', '--spots', '--no-pass-picture', ...(px.masks?.length ? ['--mask', px.masks.map((m) => (typeof m === 'string' ? m : `${m.yA}:${m.h}@${m.yB ?? m.yA}`)).join(',')] : [])];
      const r = spawnSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 64e6 }); const j = JSON.parse(r.stdout); return j.pass && !(j.spots || []).length;
    } catch (e) { return `the pictures could not be compared: ${String(e.message).slice(0, 100)}`; } finally { rmSync(tmp, { recursive: true, force: true }); }
  };
}
/** Is the file gone on the live site? Asked twice. */
async function gone(url, ask = fetch) {
  for (let i = 0; i < 2; i += 1) { if (i) await new Promise((k) => { setTimeout(k, 2000); }); const r = await ask(url, { signal: AbortSignal.timeout(20000) }).catch(() => null); if (!r || ![404, 410].includes(r.status)) return 0; if (i) return r.status; }
  return 0;
}

/** The pages that failed: → { open: [text], owner: [{ page, text, todo }] }. */
export async function pagesLeft({ rows, services, threshold, proved }) {
  const open = []; const owner = []; const blind = []; const proof = {}; const slugs = new Set(); const asked = new Map(); const isGone = (u) => { if (!asked.has(u)) asked.set(u, gone(u)); return asked.get(u); };
  for (const row of rows.filter((r) => !r.pass)) {
    const html = readTextOf(`stardust/current/pages/${row.slug}.html`); const widths = Object.entries(row.widths || {}).filter(([, r]) => !r.pass && !r.away); const away = Object.values(row.widths || {}).some((r) => r.away); const seen = new Map();
    if (!widths.length && !away) { open.push(`${row.path}: ${(row.reasons || [])[0] || 'failed'}`); slugs.add(row.slug); }
    const late = widths.length > 0 && !away && widths.every(([, r]) => r.owed && r.timeUp > 1); if (late) { for (const [w, r] of widths) blind.push({ page: row.path, text: `${row.path} at ${w}: ${r.reasons.join('; ')}` }); continue; } // eslint-disable-line no-continue
    for (const [w, r] of widths) {
      const dir = [join(GATES, `all-${w}`, row.slug), join(GATES, `${row.slug}-${w}`)].find((d) => existsSync(join(d, 'live-snapshot.json'))); const look = dir && readJson(join(dir, 'live-snapshot.json')); const causes = [];
      for (const s of services.filter((x) => x.page === row.path)) { const own = refusedFilms(readJson(join(dir || '', 'baseline.json'), {}).films, s.address); const places = [...(look ? placesOfService(look, s.address) : []), ...own.map((f) => f.place).filter(Boolean)]; causes.push({ kind: 'refused', address: s.address, places, films: own.map((f) => f.name), why: s.status ? `the file ${s.address} was refused to us (answers ${s.status})` : `${s.address} is refused to the new address`, todo: s.allow }); }
      for (const b of look ? brokenPictures(look, html, row.url) : []) for (const f of b.files) { const status = await isGone(f); if (status) { causes.push({ kind: 'missing', places: [b.place], why: `the live page shows a broken picture, ${f} answers ${status} there; the new page shows it`, todo: BROKEN_ON_LIVE.todo }); break; } }
      const compare = dir && causes.some((c) => c.places.length) && r.reasons.some((l) => PIXEL.test(l)) ? await comparer(dir, threshold) : () => false; let told = false; const places = causes.flatMap((c) => c.places);
      if (places.length) { const key = JSON.stringify([r.look, r.doc, r.reasons, places]); const at = `${row.slug} ${w}`; told = await compare(places); if (typeof told === 'string' && proved[at] === key) told = true; if (told === true) proof[at] = key; } // the pictures do not outlive the machine, their verdict does
      const x = explain(r, causes, () => told);
      for (const l of x.open) { open.push(`${row.path} at ${w}: ${l}`); slugs.add(row.slug); } for (const c of x.used) seen.set(c.why, { todo: c.todo, widths: [...(seen.get(c.why)?.widths || []), w] });
    }
    for (const [why, { todo, widths: at }] of seen) owner.push({ page: row.path, text: `${row.path} at ${at.join(', ')}: ${why}`, todo });
  }
  return { open, owner, blind, proof, slugs: [...slugs] };
}
function readTextOf(f) { try { return readFileSync(f, 'utf8'); } catch { return ''; } }

/**
 * Nothing is left but films whose player takes this machine for a robot on our page, twice, and plays on the source's page: another try of ours says nothing more, and a
 * fault of ours is not ruled out. The run stays `open`; → the line that ends it, the same words each time, or null. `open` = all that is open. Pure.
 */
export function onlyFilms(results, open, live) {
  const films = results.filter((r) => !r.pass && r.onlyHere); if (!films.length || films.length !== open.length) return null; const paths = [...new Set(films.map((r) => r.onlyHere))].sort();
  return `open: a person has to press play once, in an ordinary browser, on ${paths.map((p) => live + p).join(' and ')}. The player takes this machine for a robot there, on the source's page it plays: a fault of ours is not ruled out. If it does not play for the person either, it is to be repaired`;
}

/** The features that failed. `works(test)` runs the run's own test. Pure but for it. */
export function featuresLeft(results, features, works) {
  const open = []; const owner = []; const blind = []; const person = []; const tested = new Map();
  for (const r of results.filter((x) => !x.pass)) {
    const f = features.find((x) => x.id === r.id && r.id); const own = f?.cannotSee;
    if (r.owner) { // its checks failed beside the refusal: named, for a fault of ours can hide behind it
      const beside = results.filter((x) => x.id === r.id && !x.pass && x.owner && x.type !== 'outside').map((x) => `${x.type}: ${x.detail}`); if (r.type === 'outside') owner.push({ feature: r.feature, text: `${r.feature}: ${r.detail}${beside.length ? `. Failed with it, to be tried again once it is allowed: ${beside.join(' | ').slice(0, 300)}` : ''}`, todo: r.allow }); continue;
    } // eslint-disable-line no-continue
    if (r.person) { person.push({ feature: r.feature, text: `${r.feature}: ${r.detail}` }); continue; } // eslint-disable-line no-continue
    if (!own) { open.push(`${r.feature} (${r.type}): ${r.detail}`); continue; } // eslint-disable-line no-continue
    if (!own.test || !own.why) { open.push(`${r.feature}: cannotSee needs { test, why }`); continue; } // eslint-disable-line no-continue
    if (!tested.has(own.test)) tested.set(own.test, works(own.test));
    if (tested.get(own.test) !== true) open.push(`${r.feature} (${r.type}): ${r.detail}; ${own.test} does not prove it: ${tested.get(own.test)}`);
    else if (!blind.some((b) => b.feature === r.feature)) blind.push({ feature: r.feature, text: `${r.feature} (${r.type}): ${own.why}. ${own.test} passes`, test: own.test });
  }
  return { open, owner, blind, person };
}

const TOOLS = { delivery: other('rollout', 'record-delivery.mjs'), blocks: join(HERE, 'blocks-check.mjs'), features: other('dynamics', 'dynamics-check.mjs') };
/** tools: for the test only. → the exit code. */
export async function closeRun(argv, tools = TOOLS) {
  const arg = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : null; };
  if (argv.includes('--help') || argv.includes('-h')) { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').match(/\n\/\*\*[\s\S]*?\*\//)[0].replace(/^\n\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim()); return 0; }
  const live = (arg('live') || '').replace(/\/$/, ''); if (!arg('source') || !live) { console.error('usage: close-run.mjs --source <url> --live <https://branch--repo--org.aem.live>'); return 1; }
  const state = readJson(join(GATES, 'check/summary.json'))?.state; const { command, judgedNow, leftOf, released, releasedLine, startOf } = await import('./stopped.mjs'); const host = (arg('preview') || live.replace(/\.aem\.live$/, '.aem.page')).replace(/\/$/, ''); const again = (more = []) => command(relative(process.cwd(), HERE), 'again', ['check', '--eds-host', host, ...more]);
  const ran = Number((/\(process (\d+)\)/.exec(state || '') || [])[1]); if (ran && startOf(ran) === '') { console.error(`close-run: no answer. The last check was stopped before its end, its process is gone. Start it again, it does the rest: ${again()}. Then this command again`); return 1; }
  if (state) { console.error(`close-run: no answer. ${state}. Wait for the check, or start it again: it does the rest. Then this command again`); return 1; }
  const preview = (arg('preview') || live.replace(/\.aem\.live$/, '.aem.page')).replace(/\/$/, ''); const open = []; const run = (file, args) => spawnSync(process.execPath, [file, ...args], { encoding: 'utf8', maxBuffer: 64e6 });
  const d = run(tools.delivery, argv); if (![0, 2].includes(d.status)) throw new Error((d.stderr || d.stdout).trim().split('\n').pop()); const delivery = readJson('stardust/rollout/left.json');
  const checked = readJson(join(GATES, 'check/summary.json'), { rows: [] }); open.push(...delivery.left.filter((l) => !l.startsWith('failed: ')));
  const b = run(tools.blocks, arg('content') ? ['--content', arg('content')] : []); if (b.status) open.push(...b.stdout.trim().split('\n').slice(0, 8).map((l) => `blocks: ${l}`));
  const { buildDigest } = await import(new URL(`file://${other('dynamics', 'lib.mjs')}`).href); let report = readJson(REPORT); const p = report?._provenance || {};
  const valid = p.operated && p.origin === preview && p.live === live && p.build === buildDigest(PARITY);
  if (!valid && tools === TOOLS && other('stardust', 'own-job.mjs')) { const j = await import(new URL(`file://${other('stardust', 'own-job.mjs')}`).href); if (j.notHere('close')) return j.NOT_STARTED_EXIT; }
  if (!valid) { console.error('close-run: the features are used again, their report is not about this build'); const x = run(tools.features, ['--origin', preview, '--live', live, '--source', arg('source'), '--require-operated']); report = [0, 1].includes(x.status) ? readJson(REPORT) : null; if (!report || report._provenance.build !== buildDigest(PARITY)) throw new Error(`dynamics-check: ${(x.stderr || '').trim().split('\n').pop()}`); }
  const parity = readJson(PARITY, { features: [] }); const works = (test) => { if (!existsSync(test)) return 'the file is not there'; const x = spawnSync(process.execPath, [test, preview], { encoding: 'utf8', timeout: 180000 }); return x.status === 0 ? true : `exit ${x.status ?? 'none, over 3 minutes'}`; };
  const f = featuresLeft(report.results, parity.features || [], works); const services = [...report.results.filter((r) => r.type === 'outside' && r.owner).flatMap((r) => (r.refused || []).map((x) => ({ ...x, allow: r.allow }))), ...filesRefused(parity.features)];
  const own = other('stardust', 'own-page.mjs'); if (!own) throw new Error('own-page.mjs not found: the stardust scripts beside these are older. Copy them again to stardust/scripts/stardust/ (skills/stardust/SKILL.md § Setup)'); const { otherSiteLines, record } = await import(new URL(`file://${own}`).href); const sister = otherSiteLines(record('stardust/current').rows()); open.push(...sister.open);
  const kept = recordOrNone(); if (kept) for (const t of filesSide({ content: arg('content') || 'content' }).texts) { const l = leftFiles(t.text, kept); if (l.length) open.push(`${t.name}: ${leftLine(l)}`); } // a document that is no checked page has nobody else to say it
  const paths = rowsLeft(kept); if (paths.length) open.push(`${paths.length} old path(s) of files have no redirect, other sites link to them. Add to stardust/redirects.tsv: ${paths.slice(0, 5).map((x) => x.join(' → ')).join('; ')}${paths.length > 5 ? `; and ${paths.length - 5} more, site-files.mjs prints them` : ''}`);
  const { sourcePathOf } = await import('./gate-all.mjs'); const { documentUrl } = await import(new URL(`file://${other('stardust', 'contracts.mjs')}`).href);
  const { pages: listed } = readJson('stardust/state.json', {}); const served = (url) => documentUrl(arg('content') || 'content', sourcePathOf(url) || ''); let moved = pagesMoved(listed, served); if (moved.rows.length) moved = pagesMoved(listed, served, await redirected(live));
  if (moved.rows.length) open.push(`${moved.rows.length} page(s) have another address here and no redirect from the old one on ${live}: other sites link to it. Put the rows into stardust/redirects.tsv and publish them in the sheet /redirects: ${moved.rows.slice(0, 5).map((x) => x.join(' → ')).join('; ')}${moved.rows.length > 5 ? `; and ${moved.rows.length - 5} more of these pages` : ''}`);
  const away = goneRows(); const went = goneLines(away, away.some((x) => x.redirect) ? await redirected(live) : new Set()); open.push(...went.open); const off = goneSlugs(); const barred = refusedRows({ passed: new Set(checked.rows.filter((r) => r.pass).map((r) => r.slug)) }); const kept403 = refusedLines(barred); checked.rows = checked.rows.filter((r) => !off.has(r.slug) && !barred.has(r.slug));
  const failed = checked.rows.filter((r) => !r.pass); const pages = await pagesLeft({ rows: failed, services, threshold: checked._provenance?.threshold ?? 1, proved: readJson(OUT, {}).proof || {} });
  const { ROUNDS, alikeLine, noTimeLine, notComeLine, nothingLeft } = await import('./check-once.mjs'); const files = checked.rows.map((r) => ({ slug: r.slug, ...readJson(join(GATES, 'check/pages', `${r.slug}.json`)) })); const untimed = noTimeLine(files); const alike = alikeLine(files); const absent = notComeLine(files); const over = open.length || f.open.length || !pages.open.length ? [] : nothingLeft(checked.rows.map((r) => readJson(join(GATES, 'check/pages', `${r.slug}.json`)))) || [];
  const used = pages.slugs.length > 0 && pages.slugs.every((s) => over.includes(s)); open.push(...pages.open, ...f.open); const owner = [...pages.owner, ...f.owner, ...kept403.owner]; const blind = [...pages.blind, ...f.blind]; const looked = forClose(checked.rows); const person = [...looked.person, ...f.person]; const word = answer({ open, owner, blind, person, used });
  const repair = [...dataRepairs(checked.rows).map((d) => d.line), ...markRepairs(checked.rows), ...firstRepairs(checked.rows), ...jumpRepairs(checked.rows), ...wideRepairs(checked.rows), ...checked.rows.flatMap((r) => [...pictureRepairs(r.widths), ...turnRepairs(r.widths), ...followRepairs(r.widths), ...cardRepairs(r.widths), ...overRepairs(r.widths)].map((l) => `${r.path}: ${l}`)), ...report.results.filter((r) => r.repair).map((r) => `${r.feature}: ${r.detail}`)];
  for (const l of repair.slice(0, 20)) console.log(`REPAIR — ${l}`); if (repair.length > 20) console.log(`REPAIR — and ${repair.length - 20} more, all in ${OUT}`);
  const lost = files.filter((x) => x.pending && !judgedNow(x)).map((x) => { const { record, given } = released(x); return { name: x.path || x.slug, given, left: leftOf(record, ROUNDS) }; }); const said = releasedLine(lost, again(lost.some((x) => x.left === 'again') ? ['--again'] : [])); if (said) console.log(`do this first — ${said}`);
  const hand = handNow(); console.log(hand);
  const old = oldAddresses({ source: arg('source'), content: arg('content') || 'content' }); const beforeMove = oldAddressLine(old, arg('source'), MOVE);
  if (old.length) { writeFileSync(MOVE, oldAddressFile(old, arg('source'))); console.log(`for the owner's list — ${beforeMove}`); } else rmSync(MOVE, { force: true });
  const inFonts = existsSync('fonts') ? readdirSync('fonts') : [];
  for (const l of [...staysLines(kept), ...copyLines(kept), ...cdnLines(kept), ...went.owner, ...moved.cdn.map(([from, to]) => `the old address of a page needs a rule at the CDN, the redirects sheet can't match it: ${from} → ${to}`), ...[fontsLine(inFonts, inFonts.filter((f) => /\.(md|txt)$|^[^.]+$/i.test(f)).map((f) => readTextOf(join('fonts', f))).join('\n'))].filter(Boolean)]) console.log(`for the owner's list — ${l}`);
  const boxes = feedbackSeen((listed || []).filter((p) => p && p.slug && p.url)); const feedback = feedbackLines(boxes); for (const l of [...feedback.owner, ...popupLines(boxes)]) console.log(`for the owner's list — ${l}`);
  const visits = visitsLine(readTextOf('stardust/replica/live-loads.jsonl').split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }), arg('source'));
  const finals = checked.rows.filter((r) => r.pass && r.final).map((r) => r.path); // changed after all their other checks
  for (const l of [...went.report, ...kept403.report, ...feedback.report, ...sister.named, ...(finals.length ? [`passed at its final check: ${finals.join(', ')}`] : []), ...report.results.filter((r) => r.type === 'old-copy').map((r) => r.detail), ...(untimed ? [untimed] : []), ...(alike ? [alike] : []), ...(absent ? [absent] : []), ...looked.nothing.map((x) => x.text), ...(visits ? [visits] : [])]) console.log(`for the report — ${l}`);
  const tagged = report.results.filter((r) => r.type === 'tags'); if (tagged.length) { const { ownerTags } = await import(new URL(`file://${other('dynamics', 'tags-check.mjs')}`).href); for (const l of tagged.flatMap((r) => ownerTags(r, r.host))) console.log(`for the owner's list — ${l}`); }
  let unnamed = []; try { const s = (await import(new URL(`file://${other('dynamics', 'services.mjs')}`).href)).writeServices({ carried: report.results.flatMap((r) => r.carries || []) }); unnamed = s.missing; for (const l of s.silent || []) console.log(`for the report — ${l}`); } catch (e) { console.error(`close-run: the services could not be read: ${e.message}`); }
  for (const l of unnamed) console.log(`not in the feature list — ${l}`);
  for (const l of open) console.log(`open — ${l}`); for (const l of owner) console.log(`owner — ${l.text}. To do: ${l.todo}`); for (const l of blind) console.log(`the check cannot see — ${l.text}`); for (const l of person) console.log(`a person looks once — ${l.text}`);
  const send = report.results.filter((r) => r.sendOnce).map((r) => `${r.feature}: ${r.detail}`); for (const l of send) console.log(`one person sends it once — ${l}`);
  const bad = new Set(report.results.filter((r) => !r.pass).map((r) => r.feature)); const all = new Set([...(parity.features || []).map((x) => x.feature), ...bad]); const on = (l, how) => (l.length ? [`${new Set(l.map((x) => x.page)).size} ${how}`] : []); const noted = [...on(looked.person, 'after one look by a person'), ...on(looked.nothing.filter((x) => !x.ends), "on the run's own reading of a script"), ...((n) => (n ? [`${n} text(s) that end by themselves, by the run's own reading`] : []))(looked.nothing.filter((x) => x.ends).length)].join(', '); const counts = `${delivery.verified} of ${delivery.pages} pages pass${noted ? ` (${noted})` : ''}${went.count ? `, ${went.count} gone from the live site` : ''}${kept403.count ? `, ${kept403.count} refused by it` : ''}, ${all.size - bad.size} of ${all.size} features, owner ${owner.length}, check_cannot_see ${blind.length}, look_once ${person.length}${repair.length ? `, to repair ${repair.length}` : ''}`;
  if (EXIT[word] > 2) { const first = [...(used ? open.map((text) => ({ text })) : []), ...blind, ...owner, ...person].map((l) => l.text).join(' | ').slice(0, 700); console.log(`write to stardust/status.jsonl, skill stardust:replica, phase handoff: "event":"blocked","detail":${JSON.stringify(`${word}: ${first}`)}`); }
  const film = word === 'open' ? onlyFilms(report.results, open, live) : null; if (film) console.log(`nothing more to try; write to stardust/status.jsonl, skill stardust:replica, phase handoff: "event":"blocked","detail":${JSON.stringify(film)}`);
  writeFileSync(OUT, `${JSON.stringify({ writtenAt: new Date().toISOString(), answer: word, counts, open, repair, byHand: hand, owner, ...(beforeMove && { beforeMove }), ...(unnamed.length && { unnamed }), ...(sister.named.length && { forTheReport: sister.named }), ...(finals.length && { finalCheck: finals }), cannotSee: blind, lookOnce: person, ...(send.length && { sendOnce: send }), proof: pages.proof }, null, 1)}\n`);
  console.log(`close-run: ${word} · ${counts}`); return EXIT[word];
}
const real = (f) => { try { return realpathSync(f); } catch { return f; } };
if (process.argv[1] && fileURLToPath(import.meta.url) === real(process.argv[1])) closeRun(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e) => { console.error(`close-run: ${e.message}`); process.exitCode = 1; });
