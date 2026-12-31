#!/usr/bin/env node
/* eslint-disable no-console, max-len, no-restricted-syntax */
/**
 * skills/replica/scripts/not-seen.mjs — what the check could not see on the live page, and what you found about it. Without an answer the page does not pass.
 *
 * Usage: node not-seen.mjs                                   what the last check could not see, and which answers stand
 *        node not-seen.mjs --page <slug,…> --name "<name>" --script <address|file> --words "<words in it>" --why "<one sentence>" [--built <blocks/name>]
 *   --page    several where the same script makes the same thing on each: every page gets its own answer
 *   --name    as the check says it: canvas.wave, div.slide (2), a place with several designs that stood still while it was watched, or a button that no check presses,
 *             because that would change something for the site (a vote, a basket), or a text of ours that is gone the next day. Several that the same script serves: 'Report | Report (2)'
 *   --script  the live page's script that makes it: its address (for a script inside the page the page's own: its saved copy is read), or a file you saved
 *   --words   words that stand in that script, at the place you mean: 12 characters or more. The place is kept, a wrong one is refused. They are the rule itself, for whoever reads
 *             your answer later: the timer that changes it, the date that ends it, the press that starts it, not a line that only registers or exports the part. The script is kept beside
 *             the answer, under stardust/replica/not-seen/
 *   --why     what the script does there, for the report
 *   --built   it does show something: you built it, here. Build it with the same means as the live page (a canvas for a canvas), so that both pictures show the
 *             same. A person looks at it once in an ordinary browser: the page passes, and close-run.mjs counts it under look_once
 *             Without --built you say: by itself it shows nothing (confetti after a press), or never changes (tabs, a slider that waits for its arrows). The page passes, on your word alone: the last line counts it
 *             A text that is gone the next day: enter it only where the live page drops it by itself too ("Last day"): --script is where the live page's own rule or date for it stands, never a file
 *             of ours, and --built is not for it. An answer that was stored for the day of the picture is not taken
 *             A button: don't press it on the live page, read its script. What it does there ours has to do too: --built names the block that does it. Without: a press shows a visitor nothing there
 *
 * An answer is for one thing on one page. It falls when the page's document, the block you named or the live picture is new: look again, enter it again.
 * Writes: stardust/replica/not-seen.json, stardust/replica/not-seen/<sum>.txt. Exit 1: nothing was entered.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { codeNow } from './by-hand.mjs';

const FILE = 'stardust/replica/not-seen.json'; const PAGES = ['check', 'check-prototype'].map((d) => `stardust/replica/gates/${d}/pages`); const KEPT = 'stardust/replica/not-seen'; const WORDS_MIN = 12; const AROUND = 60; const KEPT_MAX = 1e6; // characters of a script that are kept: of a longer one the part around the place
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
const sumOf = (f) => { try { return createHash('sha256').update(readFileSync(f)).digest('hex').slice(0, 16); } catch { return null; } };
/** The words for an answer, by kind: a drawing that is empty on the live page; a place with several designs that stood still there; a control that no check presses. */
const SAYS = { empty: { nothing: 'shows nothing by itself on the live page', built: 'is not seen by any check, here or on the live page' }, still: { nothing: 'does not change by itself on the live page', built: 'changes by itself on the live page, and no check saw it there' },
  press: { nothing: 'is pressed by no check; a press shows a visitor nothing on the live page', built: 'is pressed by no check, here or on the live page', look: 'Press it once on ours' },
  ends: { nothing: 'ends by itself on the live page too' } }; const says = (x) => SAYS[x.kind] || SAYS.empty;
export const answersNow = () => readJson(FILE)?.answers || [];
const RUNS = /setInterval|IntersectionObserver|scroll|random|setTimeout|requestAnimationFrame|\.animate\(|animat|autoplay|keyframes|\.play\(|gsap|lottie|timeline|tween|ticker|interval|duration|delay|transition|transform|opacity/i; const DATE = /\b(19|20)\d\d\b|date|days?\b|today|until|expir|deadline|countdown|\bnow\b|hours?\b/i;
/**
 * Why these words are not the rule they are given for, or null. Only what is sure is refused: a line that registers, exports or imports a part tells nothing of what it does; what changes by itself
 * has something that moves it, what ends has a date or a day. That a script has NO timer stands nowhere in it: such an answer is taken, and what does run in the script is told (runsIn). quote = the
 * words with what stands around them. Pure.
 */
export function noRule({ kind, built, words, quote }) {
  const rest = words.replace(/\w*\.?\b(register|define)\w*\([^()]*\)?/g, '').replace(/\bexport\b\s*(default\s+[\w$]+|\{[^}]*\}?)/g, '').replace(/\bimport\b[^;]*/g, ''); if (rest !== words && !/[\p{L}\p{N}]{3}/u.test(rest)) return 'they only register or name the part';
  if (kind === 'still' && built && !RUNS.test(quote)) return 'nothing there moves by itself: name the timer or the animation that changes it';
  return kind === 'ends' && !DATE.test(quote) ? 'no date and no day stands there: name the rule that ends it' : null;
}
/** The places of a script where something runs by itself: [character], at most 12. Pure. */
export const runsIn = (text) => [...text.matchAll(/\b(setInterval|setTimeout|requestAnimationFrame|autoplay)\b|\.animate\(/gi)].map((m) => m.index).slice(0, 12);
/** What is new since an answer was entered: words, or null. now = { live, doc, code }. Pure. */
export function newSince(answer, width, now) {
  return !answer.live?.[width] || answer.live[width] !== now.live ? 'the live picture' : answer.doc !== now.doc ? 'the page' : answer.built && answer.code !== now.code?.[answer.built]?.sum ? answer.built : null;
}
/**
 * The things of one page × width a check could not see: items = [{ kind, name, text }], text = what the check says without an answer. Two of one name get a number.
 * → { problems: [{ kind: 'moves', text, noLook }] (another look at the live page tells nothing about it), unseen: [{ kind, name, answer? }] } for the page's record. Pure.
 */
export function judged(items, { slug, width, answers, now }) {
  const times = new Map(); const unseen = []; const problems = []; const press = []; const fell = new Set();
  for (const x of items) {
    const n = (times.get(x.name) || 0) + 1; times.set(x.name, n); const name = n > 1 ? `${x.name} (${n})` : x.name; const a = answers.find((y) => y.page === slug && y.kind === x.kind && y.name === name); const since = a && newSince(a, width, now);
    if (a && !since) unseen.push({ kind: x.kind, name, answer: { why: a.why, place: a.place, ...(a.built ? { built: a.built } : {}) } });
    else if (x.kind === 'press') { unseen.push({ kind: x.kind, name }); press.push(name); if (a) fell.add(since); } else { unseen.push({ kind: x.kind, name }); problems.push({ kind: 'moves', noLook: true, text: `${x.text}. ${a ? `The answer entered ${a.at.slice(0, 16)} has fallen, ${since} is new: look again and enter it again` : 'Then enter what you found'}: not-seen.mjs --page ${slug} --name "${name}", see its --help` }); }
  }
  // a page can have many: one line for all of them
  if (press.length) problems.push({ kind: 'moves', noLook: true, text: `${press.length} action(s) NOT TRIED: a press would change something for the site, or what it asked for was stopped. Don't press them on the live page either, read in its script what they do, and build that. ${fell.size ? `Answers entered before have fallen, ${[...fell].join(' and ')} is new: look again and enter them again` : 'Then enter what you found'}: not-seen.mjs --page ${slug} --name '${press.join(' | ')}', see its --help` });
  return { problems, unseen };
}
/** What a page's record is compared with: its document, its live picture, the code of now. */
export const stateOf = ({ doc, live }) => ({ live, doc: sumOf(doc), code: codeNow() });
/** Do the answers a recorded pass was given for still stand? */
export const stillAnswered = (unseen, slug, width, now) => (unseen || []).every((x) => { const a = x.answer && answersNow().find((y) => y.page === slug && y.kind === x.kind && y.name === x.name); return !!a && !newSince(a, width, now()); });
const answered = (rows) => { const by = new Map(); for (const r of rows) for (const [w, x] of Object.entries(r.widths || {})) for (const u of x.unseen || []) if (u.answer) { const k = `${r.slug}\0${u.kind}\0${u.name}`; const e = by.get(k) || { page: r.path || r.slug, slug: r.slug, kind: u.kind, name: u.name, ...u.answer, widths: [] }; e.widths.push(w); by.set(k, e); } return [...by.values()]; };
/** For close-run.mjs, from the pages that pass: person = built and seen by no check, nothing = shows nothing by itself. → { person: [{ page, text }], nothing: [{ page, text }] } Pure. */
export function forClose(rows) {
  const all = answered(rows.filter((r) => r.pass)); const at = (x) => `${x.page} at ${x.widths.join(', ')}: ${x.name}`;
  return { person: all.filter((x) => x.built).map((x) => ({ page: x.page, text: `${at(x)} ${says(x).built}: ${x.why} (${x.place}). Built in ${x.built}. ${says(x).look || 'Look at it once in an ordinary browser, beside the live page'}` })), nothing: all.filter((x) => !x.built).map((x) => ({ page: x.page, ...(x.kind === 'ends' ? { ends: true } : {}), text: `${at(x)} ${says(x).nothing}, by the run's own reading of the script: ${x.why} (${x.place})` })) };
}

const pageFiles = (slug) => PAGES.flatMap((d) => (existsSync(d) ? readdirSync(d).filter((f) => f.endsWith('.json') && (!slug || f === `${slug}.json`)).map((f) => readJson(join(d, f))) : [])).filter(Boolean);
/** The page's own HTML as the crawl saved it, where --script names the page itself: its scripts stand in it, and the live site is not asked. */
function savedPage(script, pages) {
  const same = (u) => String(u || '').replace(/[?#].*$/, '').replace(/\/+$/, ''); const p = (readJson('stardust/state.json')?.pages || []).find((x) => pages.includes(x.slug) && same(x.url) === same(script)); const f = p && `stardust/current/pages/${p.slug}.html`; return f && existsSync(f) ? readFileSync(f, 'utf8') : null;
}
async function read(script, pages) {
  if (!/^https?:/.test(script)) { if (!existsSync(script)) throw new Error(`${script} is not here`); return readFileSync(script, 'utf8'); }
  const saved = savedPage(script, pages); if (saved !== null) return saved;
  // the way of every live load: one at a time at the site's pace, counted, and none to a site that answered with a block page
  const { challengeMarker, liveStopped, logLiveNavigation, runLiveNavigation, stoppedLine } = await import((['../../stardust/scripts/live-session.mjs', '../stardust/live-session.mjs'].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u))).href);
  const stop = liveStopped(script); if (stop) throw new Error(stoppedLine(stop)); // also one that a browser with a window may still ask
  const load = async () => { logLiveNavigation(script); const x = await fetch(script, { signal: AbortSignal.timeout(20000) }); const text = await x.text(); return { status: () => x.status, headers: () => Object.fromEntries(x.headers), url: () => x.url, text: () => text }; };
  const r = await runLiveNavigation(null, script, load).catch((e) => { throw e.name === 'TimeoutError' ? new Error(`${script} did not answer in 20 s: save the script yourself and give the file`) : e; });
  const page = /\.m?js$/.test(new URL(script).pathname) && /^text\/html/.test(r.headers()['content-type'] || ''); // a page where a script was asked for
  if ([401, 403, 429].includes(r.status()) || challengeMarker(r) || (page && r.status() < 300)) throw new Error(`${script} is refused (${r.status()}${page ? ', a page instead of the script' : ''}): do not try another way in, tell the owner`);
  if (r.status() >= 300) throw new Error(`${script} answers ${r.status()}: is it the address the live page loads?`); return r.text();
}
function list() {
  const lines = pageFiles().flatMap((p) => { const by = new Map(); for (const [w, r] of Object.entries(p.widths || {})) for (const u of r.unseen || []) { const k = `${u.name}: ${u.answer ? `${u.answer.built ? `built in ${u.answer.built}` : says(u).nothing}, ${u.answer.why}` : 'NO ANSWER'}`; by.set(k, [...(by.get(k) || []), w]); } return [...by].map(([k, ws]) => `${p.slug} at ${ws.join(', ')}: ${k}`); });
  return lines.length ? lines : ['the last check saw everything it looked for'];
}
/** One answer: what the last check named, with the page and the live picture as they are now. */
function entryOf(page, o, { code, built, text, at, when, kept }) {
  const found = pageFiles(page).flatMap((p) => Object.entries(p.widths || {}).flatMap(([w, r]) => (r.unseen || []).filter((u) => u.name === o.name).map((u) => ({ w, kind: u.kind, at: r.unseenAt })))); if (!found.length) throw new Error(`the last check of ${page} does not name "${o.name}": ${list().join(' | ')}`);
  if (found[0].kind === 'ends' && (built || /^(\.\/)?(blocks|scripts|content|styles)\//.test(o.script))) throw new Error(`"${o.name}" is gone the next day: ${built ? '--built is not for it' : `${o.script} is ours`}, name the live page's own rule or date that ends it`);
  const quote = text.slice(Math.max(0, at - AROUND), at + o.words.length + AROUND); const no = noRule({ kind: found[0].kind, built, words: o.words, quote }); if (no) throw new Error(`these words are not the rule: ${no}. Quote the place in the script that does it`);
  const doc = sumOf(found[0].at.doc); if (!doc) throw new Error(`the document of ${page}, ${found[0].at.doc}, is not here`);
  const live = Object.fromEntries(found.map((f) => [f.w, readJson(join(f.at.dir, 'baseline.json'))?.capturedAt])); const lost = Object.keys(live).filter((w) => !live[w]); if (lost.length) throw new Error(`the live picture of ${page} at ${lost.join(', ')} is not here`);
  return { page, kind: found[0].kind, name: o.name, why: o.why.replace(/\s+/g, ' '), script: o.script, place: `${o.script}, character ${at}`, quote, kept: kept.file, ...(built ? { built, code: code[built].sum } : {}), live, doc, at: when };
}
async function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').match(/\n\/\*\*[\s\S]*?\*\//)[0].replace(/^\n\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim()); return; }
  if (!argv.length) { list().forEach((l) => console.log(l)); return; }
  const o = {}; for (let i = 0; i < argv.length; i += 2) { const k = argv[i]; if (!['--page', '--name', '--script', '--words', '--why', '--built'].includes(k) || !argv[i + 1]?.trim() || argv[i + 1].startsWith('--')) throw new Error(`${k}: see --help`); o[k.slice(2)] = argv[i + 1].trim(); }
  for (const k of ['page', 'name', 'script', 'words', 'why']) if (!o[k]) throw new Error(`--${k} is missing, see --help`);
  if (o.words.length < WORDS_MIN) throw new Error(`--words needs ${WORDS_MIN} characters or more`); const code = codeNow(); const built = o.built?.replace(/\/+$/, ''); if (built && !code[built]) throw new Error(`${built} is not here: name the block (blocks/<name>) or the file (scripts/<file>) that draws it`);
  const [asked, names] = [[o.page, ','], [o.name, ' | ']].map(([l, by]) => [...new Set(l.split(by).map((x) => x.trim()).filter(Boolean))]); const text = await read(o.script, asked); const at = text.indexOf(o.words); if (at < 0) throw new Error(`these words do not stand in ${o.script}`); const when = new Date().toISOString();
  const from = text.length > KEPT_MAX ? Math.max(0, Math.min(at - KEPT_MAX / 2, text.length - KEPT_MAX)) : 0; const part = text.slice(from, from + KEPT_MAX); const kept = { file: `${KEPT}/${createHash('sha256').update(part).digest('hex').slice(0, 16)}.txt` };
  const entries = asked.flatMap((page) => names.map((name) => entryOf(page, { ...o, name }, { code, built, text, at, when, kept }))); const same = (a) => entries.some((e) => a.page === e.page && a.kind === e.kind && a.name === e.name);
  mkdirSync(KEPT, { recursive: true }); writeFileSync(kept.file, part);
  mkdirSync(dirname(FILE), { recursive: true }); const tmp = `${FILE}.${process.pid}.tmp`; writeFileSync(tmp, `${JSON.stringify({ answers: [...answersNow().filter((a) => !same(a)), ...entries] }, null, 1)}\n`); renameSync(tmp, FILE);
  for (const e of entries) console.log(`entered: ${e.page} at ${Object.keys(e.live).join(', ')}: ${e.name} ${built ? `built in ${built}, a person looks at it once` : says(e).nothing} (${e.place})`); if (!built && entries.some((e) => e.kind === 'still')) { const l = runsIn(text); if (l.length) console.log(`In this script something runs by itself at character ${l.join(', ')}: read these places before you say that it never changes`); } console.log('Check again');
}
const real = (f) => { try { return realpathSync(f); } catch { return f; } };
if (process.argv[1] && fileURLToPath(import.meta.url) === real(process.argv[1])) main(process.argv.slice(2)).catch((e) => { console.error(`not-seen: ${e.message}. Nothing was entered`); process.exitCode = 1; });
