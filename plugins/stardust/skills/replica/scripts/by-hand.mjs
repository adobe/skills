#!/usr/bin/env node
/* eslint-disable no-console, max-len, no-restricted-syntax */
/**
 * skills/replica/scripts/by-hand.mjs — what no check sees was compared by hand: what, at which widths, on which code, and what is left.
 *
 * Usage: node by-hand.mjs                                                    what is compared, what is left, in one line
 *        node by-hand.mjs --did <kind,…> --widths <px,…> [--only <file,…>]   enter what you compared, on one page of each type
 *   kinds:  pointer (its shape) · hover (what it changes) · focus (the keyboard focus) · tabs (links that open a new tab) · forms (swipes, forms, dialogs)
 *   widths: 1440 and 360
 *   --only  names from "look again" (blocks/header, styles/styles.css): only these were looked at again, the rest stands as it was compared
 *
 * At 1440 the freeze has read what the pointer, the focus and target do on the live page (page-file.mjs, "Pointer and keyboard focus"); page-file.mjs off names
 * what is different on ours. Left for you: 360, and what a script does. No load of the live page for the rest.
 *
 * Enter only what you have really compared. An entry counts for the code of the last check that was started (check-once.mjs keeps it): that is what is on the
 * host. What a repair changes after that is named, to be looked at again: a block by its name, a sheet by the rules that differ. It fails nothing.
 * It follows blocks, styles and scripts only: after a repair in a page's content (where a link goes, the fields of a form) compare that place again yourself.
 * check-once.mjs and close-run.mjs say the same line, also to a session that begins later.
 * Writes: stardust/replica/gates/check/by-hand.json. Exit 1: nothing was entered.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCss } from './css-rules.mjs';

const FILE = 'stardust/replica/gates/check/by-hand.json';
export const KINDS = { pointer: 'pointer', hover: 'hover', focus: 'keyboard focus', tabs: 'links that open a new tab', forms: 'swipes, forms and dialogs' };
export const HAND_WIDTHS = [1440, 360];
const RULES = 4; const FILES = 10; // so many are named before the rest is counted
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 10);
const idOf = (code) => hash(Object.entries(code).map(([f, x]) => `${f} ${x?.sum}`).sort().join('\n'));
const some = (l, n) => `${l.slice(0, n).join(', ')}${l.length > n ? ` and ${l.length - n} more` : ''}`;

/** The rules of a sheet by their selector, each with a digest of what it sets. Pure. */
export function rulesOf(css) {
  const by = {}; try { for (const r of parseCss(css)) { const k = [...(r.media || []), r.selector].join(' ').replace(/\s+/g, ' ').trim(); (by[k] ||= []).push(String(r.body).replace(/\s+/g, ' ').trim()); } } catch { return {}; }
  return Object.fromEntries(Object.entries(by).map(([k, l]) => [k, hash(l.join('\0'))]));
}
/** The code of the build that can change what is compared by hand: { 'blocks/<name>': { sum }, 'styles/<file>': { sum, rules }, 'scripts/<file>': { sum } }. */
export function codeNow(root = '.') {
  const code = {}; const names = (d) => (existsSync(join(root, d)) ? readdirSync(join(root, d), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)) : []); const text = (f) => readFileSync(join(root, f), 'utf8');
  const within = (d) => names(d).flatMap((e) => (e.isDirectory() ? within(`${d}/${e.name}`) : /\.(css|js)$/.test(e.name) ? [`${d}/${e.name}`] : []));
  for (const e of names('blocks')) if (e.isDirectory()) { const files = within(`blocks/${e.name}`); if (files.length) code[`blocks/${e.name}`] = { sum: hash(files.map((f) => `${f}\0${text(f)}`).join('\0')) }; }
  for (const f of within('styles')) if (f.endsWith('.css')) { const css = text(f); code[f] = { sum: hash(css), rules: rulesOf(css) }; }
  for (const f of within('scripts')) if (f.endsWith('.js')) code[f] = { sum: hash(text(f)) };
  return code;
}
/** What differs since an entry: ["blocks/header", "styles/styles.css (span.button)"]. What is new counts, what is gone does not. Pure. */
export function changedIn(then, now) {
  return Object.entries(now).filter(([f, x]) => then[f]?.sum !== x.sum).map(([f, x]) => {
    const was = then[f]?.rules; if (!was || !x.rules) return f; const rules = [...new Set([...Object.keys(x.rules), ...Object.keys(was)])].filter((k) => was[k] !== x.rules[k]);
    const order = (a, b) => Object.keys(a).filter((k) => k in b).join('\0'); return rules.length ? `${f} (${some(rules, RULES)}${order(was, x.rules) === order(x.rules, was) ? '' : ', and the order of its rules'})` : f;
  });
}
const at = (ws) => (ws.length ? ` at ${ws.join(' and ')}` : '');
const grouped = (parts) => { const by = new Map(); for (const [k, w] of parts) by.set(k, [...(by.get(k) || []), w]); const same = new Map(); for (const [k, ws] of by) { const key = ws.join(' and '); same.set(key, [...(same.get(key) || []), k]); } return [...same].map(([, ks]) => `${ks.map((k) => KINDS[k]).join(', ')}${at(by.get(ks[0]))}`).join('; '); };
/** One line for by-hand.json and the code of now: what stands, what to look at again, what nobody has compared. No entry, or one that cannot be read, is "not compared yet". Pure. */
export function handLine(rec, now) {
  const stands = []; const again = new Map(); const never = [];
  for (const k of Object.keys(KINDS)) for (const w of HAND_WIDTHS) {
    const then = rec?.codes?.[rec?.compared?.[k]?.[w]?.code]; if (!then || !Object.keys(then).length) { never.push([k, w]); continue; } // eslint-disable-line no-continue
    const diff = changedIn(then, now); if (!diff.length) stands.push([k, w]); else { const key = some(diff, FILES); again.set(key, [...(again.get(key) || []), [k, w]]); }
  }
  const parts = [stands.length ? `compared: ${grouped(stands)}` : '', again.size ? `look again, only at what changed since: ${[...again].map(([what, l]) => `${what} [${grouped(l)}]`).join('; ')}` : '', never.length ? `not compared yet: ${grouped(never)}` : ''].filter(Boolean);
  return `by hand, fails nothing: ${parts.join(' · ')}${again.size || never.length ? ' · enter it with by-hand.mjs --did' : ''}`;
}
/** The record with one more entry. only = the files that were looked at again; the others keep the code they were compared with. Pure. */
export function entered(rec, { kinds, widths, only = null, now, when }) {
  const old = rec && typeof rec === 'object' ? rec : {}; const codes = { ...old.codes }; const compared = { ...old.compared }; const base = old.codes?.[old.base] || now;
  for (const k of kinds) for (const w of widths) {
    let code = base; if (only) { const was = codes[compared[k]?.[w]?.code]; if (!was) throw new Error(`${KINDS[k]} at ${w} was not compared yet: enter it without --only`); code = { ...was, ...Object.fromEntries(only.map((f) => [f, base[f]])) }; }
    const id = idOf(code); codes[id] = code; compared[k] = { ...compared[k], [w]: { at: when, code: id } };
  }
  const used = new Set([old.base, ...Object.values(compared).flatMap((x) => Object.values(x).map((e) => e.code))]); return { ...old, compared, codes: Object.fromEntries(Object.entries(codes).filter(([id]) => used.has(id))) };
}
const write = (rec) => { mkdirSync(dirname(FILE), { recursive: true }); const t = `${FILE}.${process.pid}.tmp`; writeFileSync(t, `${JSON.stringify(rec)}\n`); renameSync(t, FILE); };
/** A check starts: what is compared from now on is this code. said = it has told to compare. */
export function checkStarts(said = false) { const old = readJson(FILE) || {}; const now = codeNow(); const base = idOf(now); const used = new Set(Object.values(old.compared || {}).flatMap((x) => Object.values(x || {}).map((e) => e.code))); write({ ...old, ...(said ? { said: new Date().toISOString() } : {}), base, codes: { ...Object.fromEntries(Object.entries(old.codes || {}).filter(([id]) => used.has(id))), [base]: now } }); }
export const wasSaid = () => !!readJson(FILE)?.said;
export const handNow = () => handLine(readJson(FILE), codeNow());

function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').match(/\n\/\*\*[\s\S]*?\*\//)[0].replace(/^\n\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim()); return 0; }
  const o = {}; for (let i = 0; i < argv.length; i += 2) { const k = argv[i]; if (!['--did', '--widths', '--only'].includes(k) || !argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(`${k}: see --help. Nothing was entered`); o[k.slice(2)] = argv[i + 1].split(',').map((x) => x.trim()).filter(Boolean); }
  if (argv.length) {
    const kinds = o.did || []; const widths = (o.widths || []).map(Number); const wrong = kinds.filter((k) => !Object.hasOwn(KINDS, k)); const now = codeNow();
    if (!kinds.length || wrong.length) throw new Error(`--did takes ${Object.keys(KINDS).join(', ')}${wrong.length ? `, not ${wrong.join(', ')}` : ''}. Nothing was entered`);
    if (!widths.length || widths.some((w) => !HAND_WIDTHS.includes(w))) throw new Error(`--widths takes ${HAND_WIDTHS.join(' and ')}. Nothing was entered`);
    const rec = readJson(FILE); const base = rec?.codes?.[rec.base] || now; const unknown = (o.only || []).filter((f) => !Object.hasOwn(base, f)); if (o.only && (!o.only.length || unknown.length)) throw new Error(`--only takes names of the build's code (blocks/<name>, styles/<file>), as the last check found them, not ${unknown.join(', ') || 'nothing'}. Nothing was entered`);
    if (!Object.keys(base).length) throw new Error('there is no code here: start it in the project\'s root. Nothing was entered');
    write(entered(rec, { kinds, widths, only: o.only || null, now, when: new Date().toISOString() }));
  }
  console.log(handNow()); return 0;
}
const real = (f) => { try { return realpathSync(f); } catch { return f; } };
if (process.argv[1] && fileURLToPath(import.meta.url) === real(process.argv[1])) { try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error(`by-hand: ${e.message}`); process.exitCode = 1; } }
