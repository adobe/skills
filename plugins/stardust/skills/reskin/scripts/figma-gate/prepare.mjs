// skills/reskin/scripts/figma-gate/prepare.mjs — what every Figma check starts from: the page joined to
// the mapping (B0), the Figma boxes of the roots the checks file names, and the validated checks. A page
// that drifted from the mapping stops here (`drift: true`, nothing else is loaded); an invalid checks
// file is a usage error listing every problem, and so is a checks file or a type CSS written for slots that now
// hold other content (fingerprint.mjs).
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { UsageError } from '../figma/errors.mjs';
import { loadBoxes } from './boxes.mjs';
import { derivePreviewSelectors } from './derive.mjs';
import { rootsNamed, validateChecks } from './checks.mjs';
import { checkChecks, cssFingerprints, readStamp, slotFingerprints, staleList, staleSlots, writeStamp } from './fingerprint.mjs';
import { readInputs, workDir } from './io.mjs';
import { runJoin } from './join.mjs';
import { localTarget } from './target.mjs';
import { typeCssPath } from './type-css.mjs';

// The checks file against the content it was validated for (fingerprint.mjs): a section whose entries are unchanged
// while its slot now holds other content (a re-scoped capture renumbers slots) is a usage error naming the slots; else
// the stamp beside the checks file is brought up to date. → 'new' (no stamp before: nothing to compare), 'kept', or
// null (no content model to fingerprint).
export function stampChecks({ dir, slug, inputs }) {
  if (!inputs.contentModel) return null;
  const previous = readStamp(dir, slug);
  const { stale, stamp } = checkChecks(inputs.checks, previous, slotFingerprints(inputs.contentModel));
  if (stale.length) throw new UsageError(`${dir}/reskin/figma-checks/${slug}.json was written for other content: ${staleList(stale)} — the capture's slots changed (a new scope renumbers them): regenerate the checks file for the current content model and mapping, then re-run type-css`);
  if (JSON.stringify(previous) !== JSON.stringify(stamp)) writeStamp(dir, slug, stamp);
  return previous ? 'kept' : 'new';
}

// The page's type CSS against the current content model: rules written for slots that now hold other content are a
// usage error (re-run type-css). → 'current', 'unverified' (written before fingerprints), or null (no file / no model).
export function typeCssCurrent({ dir, slug, model }) {
  const file = typeCssPath(dir, slug);
  if (!model || !existsSync(file)) return null;
  const recorded = cssFingerprints(readFileSync(file, 'utf8'));
  if (!recorded) return 'unverified';
  const stale = staleSlots(recorded, slotFingerprints(model));
  if (stale.length) throw new UsageError(`${file} styles slots that now hold other content: ${staleList(stale)} — re-run figma-gate.mjs type-css --page ${slug} --url <page> (after regenerating the checks file if its slots changed too)`);
  return 'current';
}

// The boxes of the roots a passed join and its checks file name, the validated checks and their per-slot coverage
// floor ({ styles: { covered, total }, widths, waived }); an invalid checks file is a usage error listing every problem,
// and with `out` (the regime's evidence directory) the whole list is also written to out/floor-problems.txt, which the
// error ends with: a run-bg wait shows the last lines of the output only. A valid file removes a stale list.
// inputs holds checks, donorTokens and contentModel (readInputs; the last optional, for the capacity check and the
// fingerprints). waiverBudget (percent) raises the waiver budget; budget is the count
// validateChecks made of it ({ limitPct, required, excused, mobileRequired, mobileExcused }); stamp is stampChecks'.
export function checksFor({ dir, slug, inputs, join, out = null, waiverBudget }) {
  const boxes = loadBoxes(dir, rootsNamed(inputs.checks, join));
  const { sections, problems, coverage, budget } = validateChecks(inputs.checks, { join, boxes, tokens: inputs.donorTokens, waiverBudget, model: inputs.contentModel });
  const listFile = out ? pathJoin(out, 'floor-problems.txt') : null;
  if (!problems.length) {
    if (listFile) rmSync(listFile, { force: true });
    return { boxes, checks: sections, coverage, budget, stamp: stampChecks({ dir, slug, inputs }) };
  }
  if (listFile) {
    mkdirSync(out, { recursive: true });
    writeFileSync(listFile, `${problems.join('\n')}\n`);
  }
  throw new UsageError(`${dir}/reskin/figma-checks/${slug}.json has ${problems.length} problem(s):\n${problems.map((p) => `  ${p}`).join('\n')}${listFile ? `\nfull list: ${listFile}` : ''}`);
}

// → { drift: true, join, out } or { drift: false, target, join, boxes, tokens, rules, checks, coverage, budget, selectors, out,
// stamp, typeCss, fingerprints }, where rules is curation-rules.json, checks is validateChecks(...).sections and coverage
// its per-slot coverage floor. target is the regime to measure: the local page at url by default, or a built Target
// (previewTarget for a deployed preview); out is that regime's work dir. On a preview the entries with no
// previewSelector get one derived (derive.mjs): the returned target carries them, selectors is { derived, kept, missed }
// (null on the local regime). typeCss false skips the type CSS check (the type-css step, which rewrites the file);
// typeCss is typeCssCurrent's answer, fingerprints the content model's (slotFingerprints, null without a model).
export async function prepare({ dir, slug, url, target = localTarget(url), waiverBudget, typeCss = true }) {
  const inputs = readInputs(dir, slug, ['mapping', 'contentModel', 'rules', 'donorTokens', 'checks']);
  const out = workDir(dir, slug, target.regime);
  const join = await runJoin({ target, inputs, out, page: slug });
  if (!join.pass) return { drift: true, join, out };
  const { boxes, checks, coverage, budget, stamp } = checksFor({ dir, slug, inputs, join, out, waiverBudget });
  const typeCssState = typeCss ? typeCssCurrent({ dir, slug, model: inputs.contentModel }) : null;
  let selectors = null;
  let measured = target;
  if (target.regime === 'preview') {
    const { target: withDerived, ...found } = await derivePreviewSelectors({ target, join, checks, out });
    measured = withDerived;
    selectors = found;
  }
  return { drift: false, target: measured, join, boxes, tokens: inputs.donorTokens, rules: inputs.rules, checks, coverage, budget, selectors, out, stamp, typeCss: typeCssState, fingerprints: inputs.contentModel ? slotFingerprints(inputs.contentModel) : null };
}
