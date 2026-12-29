/* eslint-disable max-len */
/**
 * used.mjs — which features of the list were used and worked, as they are written there now: stardust/qa/features-used.json, `{ <id>: { key, pass, why, at } }`,
 * written by every run of dynamics-check.mjs. The page check (replica/check-once.mjs) reads it: while pages are judged it has the features used that no check
 * has used yet or that failed. It is a note for the way there, no verdict: at the end the features are used once more, all of them (close-run.mjs).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const USED = 'stardust/qa/features-used.json';
export const PARITY = 'stardust/dynamics/parity.json';
const read = (f, or) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return or; } };
/** One entry of the list on one host: another check, address or host makes it new. */
export const keyOf = (f, origin) => createHash('sha256').update(JSON.stringify([origin, f])).digest('hex').slice(0, 16);
export const idOf = (f) => String(f.id || f.feature);
const out = (f) => /^decided-out/.test(f.status || '');

/** The features to use now: never used as they are written, or failed. Not one that only a person can judge: no further try is of use. Pure. */
export const featuresDue = (features, used, origin) => features.filter((f) => { if (out(f)) return false; const u = used[idOf(f)]; return !u || u.key !== keyOf(f, origin) || !(u.pass || u.person); });

/** What this use says of these features. `results` = the rows of replay(), `missing(f)` = what the list itself lacks for it. Pure. */
export function noteUse(used, features, results, { origin, at, missing = () => [] }) {
  const next = { ...used };
  for (const f of features) {
    const bad = results.filter((r) => (r.id || r.feature) === (f.id || f.feature) && !r.pass && !r.owner && !r.repair); const why = [...bad.filter((r) => !r.person).map((r) => `${r.type}: ${r.detail}`), ...missing(f)];
    next[idOf(f)] = { feature: f.feature, key: keyOf(f, origin), pass: !bad.length && !why.length, ...(why.length ? { why } : bad.length && { person: true }), ...((f.outside || []).length && { outside: true }), at };
  }
  return next;
}

/** For the page check: the list, what of it is due, and what does not work as last used. `list` null = there is none, or it cannot be read. */
export function featuresNow(origin) {
  const list = read(PARITY, null); if (!list || !Array.isArray(list.features)) return { list: null, due: [], broken: [] };
  const used = read(USED, {}); const known = list.features.filter((f) => !out(f)).map((f) => ({ f, u: used[idOf(f)] })).filter(({ f, u }) => u && u.key === keyOf(f, origin));
  return { list: list.features.filter((f) => !out(f)), persons: known.filter(({ u }) => u.person).length, due: featuresDue(list.features, used, origin), broken: known.filter(({ u }) => !u.pass && !u.person).map(({ u }) => u), works: known.filter(({ u }) => u.pass).length };
}
/** One feature that does not work, in a line. Pure. */
export const sayBroken = (u) => `${u.feature}: ${u.why.join('; ').replace(/\s+/g, ' ').slice(0, 300)}${u.outside ? ' (its service may refuse our address: the full check tells)' : ''}`;
