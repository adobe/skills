// skills/reskin/scripts/figma-gate/fingerprint.mjs — which content a per-slot Figma input was written for. The type CSS
// (reskin/figma-type/<slug>.css) and the checks file (reskin/figma-checks/<slug>.json) are keyed by slot id, and a
// re-captured page with another scope renumbers its slots: an input left from before lands on other content (the
// AstraZeneca r-d s09 "Our catalysts" took the 60px white hero title of the old s09). A slot's fingerprint is its first
// heading in content-model.json, else the start of its visible text. type-css writes the fingerprints of the slots it
// styles into the CSS (`/* stardust:figma-slots {…} */`); the checks file is the agent's, so figma-gate keeps a stamp
// beside it (<slug>.slots.json: per section, the sha of its entries and the fingerprint it was validated for) — a
// generator never has to cooperate, and copying today's fingerprints into stale entries cannot fake it. A section
// whose entries are unchanged while its slot's fingerprint changed is stale; a changed section is the agent's new
// pairing and is stamped again. Pure but for the stamp's read and write.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 60);

/** slot → fingerprint over content-model.json sections ({ slot, headings: [{ text }], visibleText }). Pure. */
export function slotFingerprints(model) {
  const out = {};
  for (const s of model?.sections ?? []) {
    if (!s?.slot) continue;
    const h = (s.headings ?? []).map((x) => norm(typeof x === 'string' ? x : x?.text)).find(Boolean);
    out[s.slot] = h || norm(s.visibleText) || '';
  }
  return out;
}

const MARK = /\/\* stardust:figma-slots (\{[\s\S]*?\}) \*\//;
/** The CSS comment type-css writes: the fingerprints of the slots its rules style. */
export const slotsComment = (fingerprints) => `/* stardust:figma-slots ${JSON.stringify(fingerprints).replace(/\*\//g, '* /')} */`;
/** The fingerprints a type CSS records, or null for a file written before fingerprints. Pure. */
export function cssFingerprints(css) {
  const m = MARK.exec(String(css ?? ''));
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch { return null; }
}

/** [{ slot, was, now }] for each recorded slot whose fingerprint is not the current one (a slot gone: now null). Pure. */
export function staleSlots(recorded, current) {
  return Object.entries(recorded ?? {}).filter(([slot, fp]) => (current?.[slot] ?? null) !== fp).map(([slot, was]) => ({ slot, was, now: current?.[slot] ?? null }));
}

export const stampPath = (dir, slug) => join(dir, 'reskin', 'figma-checks', `${slug}.slots.json`);
const sectionSha = (section) => createHash('sha1').update(JSON.stringify(section ?? null)).digest('hex').slice(0, 12);

/**
 * The checks file against its stamp and the current fingerprints → { stale: [{ slot, was, now }], stamp } where stamp
 * is the one to write (null when stale: nothing is blessed). No stamp yet (`previous` null): nothing is stale, the
 * stamp is new (unverified: the caller says so). Pure.
 */
export function checkChecks(checks, previous, current) {
  const sections = checks?.sections && typeof checks.sections === 'object' ? checks.sections : {};
  const stale = [];
  const next = { version: 1, sections: {} };
  for (const [slot, section] of Object.entries(sections)) {
    const sha = sectionSha(section);
    const was = previous?.sections?.[slot];
    const now = current?.[slot] ?? null;
    if (was && was.sha === sha && was.fingerprint !== now) stale.push({ slot, was: was.fingerprint, now });
    next.sections[slot] = { sha, fingerprint: now };
  }
  return { stale, stamp: stale.length ? null : next };
}

export function readStamp(dir, slug) {
  const f = stampPath(dir, slug);
  if (!existsSync(f)) return null;
  try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; }
}
export const writeStamp = (dir, slug, stamp) => writeFileSync(stampPath(dir, slug), `${JSON.stringify(stamp, null, 2)}\n`);

/** One line naming stale slots: `s09 (written for "putting patients…", now "our catalysts…")`. */
export const staleList = (stale) => stale.map((s) => `${s.slot} (written for "${s.was}", now ${s.now === null ? 'no such slot' : `"${s.now}"`})`).join(', ');
