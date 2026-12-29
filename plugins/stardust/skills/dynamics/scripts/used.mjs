/* eslint-disable max-len */
/**
 * used.mjs — which features of the list were used and worked, as they are written there now: stardust/qa/features-used.json, `{ <id>: { key, pass, code, fails, why, at } }`,
 * written by every run of dynamics-check.mjs. The page check (replica/check-once.mjs) reads it: while pages are judged it has the features used that no check
 * has used yet or that failed. It is a note for the way there, no verdict: at the end the features are used once more, all of them (close-run.mjs).
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildDigest } from './lib.mjs';

export const USED = 'stardust/qa/features-used.json';
export const PARITY = 'stardust/dynamics/parity.json';
export const REPORT = 'stardust/qa/dynamics-report.json';
const read = (f, or) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return or; } };
/** One entry of the list on one host: another check, address or host makes it new. */
export const keyOf = (f, origin) => createHash('sha256').update(JSON.stringify([origin, f])).digest('hex').slice(0, 16);
export const idOf = (f) => String(f.id || f.feature);
const out = (f) => /^decided-out/.test(f.status || '');

/** The build that a use is about: content and code, without the list. */
export const codeNow = () => buildDigest('');
const FAILS = 2; // a feature that failed so often on one build gives the same answer again, and its service gets the same request again
/**
 * The features to use now: never used as they are written, or failed. Not one that only a person can judge, nor one that failed twice on this build (`code`):
 * it stays named, and is used again after a change. Pure.
 */
export const featuresDue = (features, used, { origin, code }) => features.filter((f) => { if (out(f)) return false; const u = used[idOf(f)]; return !u || u.key !== keyOf(f, origin) || !(u.pass || u.person || (u.code === code && u.fails >= FAILS)); });

/** What this use says of these features. `results` = the rows of replay(), `missing(f)` = what the list itself lacks for it. Pure. */
export function noteUse(used, features, results, { origin, code, at, missing = () => [] }) {
  const next = { ...used };
  for (const f of features) {
    const bad = results.filter((r) => (r.id || r.feature) === (f.id || f.feature) && !r.pass && !r.owner && !r.repair); const why = [...bad.filter((r) => !r.person).map((r) => `${r.type}: ${r.detail}`), ...missing(f)];
    const key = keyOf(f, origin); const old = used[idOf(f)] || {};
    next[idOf(f)] = { feature: f.feature, key, pass: !bad.length && !why.length, code, ...(why.length ? { why, fails: old.key === key && old.code === code && old.fails ? old.fails + 1 : 1 } : bad.length && { person: true }), ...((f.outside || []).length && { outside: true }), at };
  }
  return next;
}

/** For the page check: the list, what of it is due, never used, and what does not work as last used. `list` null = there is none, or it cannot be read. */
export function featuresNow(origin, code = codeNow()) {
  const list = read(PARITY, null); if (!list || !Array.isArray(list.features)) return { list: null, due: [], never: [], broken: [] };
  const used = read(USED, {}); const known = list.features.filter((f) => !out(f)).map((f) => ({ f, u: used[idOf(f)] })).filter(({ f, u }) => u && u.key === keyOf(f, origin));
  return { list: list.features.filter((f) => !out(f)), persons: known.filter(({ u }) => u.person).length, due: featuresDue(list.features, used, { origin, code }), never: featuresDue(list.features, Object.fromEntries(Object.entries(used).map(([id, u]) => [id, { ...u, pass: true }])), { origin, code }), broken: known.filter(({ u }) => !u.pass && !u.person).map(({ u }) => u), works: known.filter(({ u }) => u.pass).length };
}
/** One feature that does not work, in a line. Pure. */
export const sayBroken = (u) => `${u.feature}: ${u.why.join('; ').replace(/\s+/g, ' ').slice(0, 300)}${u.outside ? ' (its service may refuse our address: dynamics-check.mjs without --open tells, do not wait for the end with it)' : ''}${u.fails >= FAILS ? ' (used twice, not again before something changes here. Repaired elsewhere, an index or a sheet? dynamics-check.mjs --open --again)' : ''}`;

/**
 * What the last full replay found of ours to repair and fails nothing (a widget without a link for the day its service gives nothing), by feature, until a replay no longer finds it: only a
 * full replay asks (dynamics-check.mjs without --open, close-run.mjs). After a change it may be repaired already, and the line says so. Pure. → lines
 */
export const repairsOf = (report, list, code) => (report?.results || []).filter((r) => r.repair && (list || []).some((f) => !out(f) && idOf(f) === String(r.id || r.feature)))
  .map((r) => `${r.feature}: ${r.detail}${report._provenance?.code === code ? '' : ` (found at ${String(report._provenance?.writtenAt || '').slice(11, 16) || 'another time'}, the build has changed since. Repaired already? Then leave it: close-run.mjs asks again)`}`);
export const repairsNow = (code = codeNow()) => repairsOf(read(REPORT, null), read(PARITY, null)?.features, code);

const KINDS = { forms: /<form\b/i, 'films or frames': /<(video|iframe)\b/i, 'controls that open or switch something': /\saria-(expanded|haspopup)=|\srole=["']?tab\b|<(button|select|details)\b/i };
/** What the capture shows of dynamic features, so that nobody calls a site without any that has some: what dynamics-detect found (its tags aside), and the saved pages. → lines */
export function seenOnSource({ found = 'stardust/current/_dynamics.json', pages = 'stardust/current/pages' } = {}) {
  const l = (read(found, {}).findings || []).filter((x) => x.class !== 'T').length; let files = []; try { files = readdirSync(pages).filter((f) => f.endsWith('.html')); } catch { /* none saved */ }
  const texts = files.map((f) => { try { return readFileSync(join(pages, f), 'utf8'); } catch { return ''; } });
  return [...(l ? [`${l} found by dynamics-detect`] : []), ...Object.entries(KINDS).map(([k, re]) => [k, texts.filter((t) => re.test(t)).length]).filter(([, n]) => n).map(([k, n]) => `${k} on ${n} of ${texts.length} pages`)];
}
