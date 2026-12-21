/**
 * skills/stardust/scripts/lib/gates.mjs
 * Owns the published gate history for replica and rollout. No I/O.
 */

/** Check the criteria that ran, even when the comparison or another probe failed. */
export function failedCriterion(row) {
  if (Array.isArray(row.failing)) {
    return row.failing.some((name) => name !== 'capture' && name !== 'probe');
  }
  return [row.clipPass, row.contentPass, row.unitPass, row.heightPass].includes(false);
}

/** A capture or probe error alone gives no verdict. */
export function gateRowVerdict(row) {
  if (!row || row.staleEds) return null;
  if (row.probeErrors?.length) return failedCriterion(row) ? false : null;
  if (row.pass || ('passWithOverride' in row ? row.passWithOverride : row.override)) return true;
  return row.pct != null || failedCriterion(row) ? false : null;
}

/** Previews and live AEM builds need CSS proof. Local and custom hosts do not. */
export const isEdge = (url) => /\.(?:aem|hlx)\.(?:page|live)$/i.test(new URL(url).hostname);

/** Both regular AEM passes and published overrides need a measured capture. */
export function needsGateProof(row) {
  return !!row.edsOrigin && gateRowVerdict(row) === true && (!row.pass || isEdge(row.edsOrigin));
}

/** A page can have independent live and preview results at the same width. */
export const gateTarget = (width, origin) => origin ? width + 'px on ' + origin : String(width);

function staleCheck(hit, last) {
  const measured = last?.measured;
  const measurementId = hit.row.measurementId || last?.stale?.row.measurementId
    || measured?.row.measurementId;
  const row = { ...hit.row, staleEds: true, measurementId };
  return { measured, stale: { ...hit, row } };
}

/** Store the last decisive check for one page at each width and origin. */
export function recordGate(targets, width, hit) {
  const { row, at } = hit;
  const key = gateTarget(width, row.edsOrigin);
  const last = targets.get(key);
  if (last && at < (last.stale || last.measured).at) return false;
  if (!row.staleEds && row.measurementId && last?.stale?.row.measurementId === row.measurementId) {
    return false;
  }
  if (row.staleEds) targets.set(key, staleCheck(hit, last));
  else if (gateRowVerdict(row) === false || (row.pct != null && !row.probeErrors?.length)) {
    targets.set(key, { measured: hit });
  } else if (row.edsOrigin && !last?.stale && gateRowVerdict(last?.measured?.row) !== false) {
    const stale = { ...hit, row: { ...row, pass: null, pct: null } };
    targets.set(key, staleCheck(stale, last));
  } else return null;
  return true;
}

/** Return outstanding failures and stale checks for a page, across all targets. */
export function gateHolds(targets) {
  let failure;
  let stale;
  for (const { measured, stale: pending } of targets.values()) {
    if (pending) stale = pending;
    if (measured && gateRowVerdict(measured.row) === false) {
      if (!failure || measured.at >= failure.at) failure = measured;
    }
  }
  return { failure, stale };
}
