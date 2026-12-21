/**
 * skills/stardust/scripts/lib/gates.mjs
 * Owns the published gate history for replica and rollout. No I/O.
 */

/** A capture error has no verdict unless another check failed or an override applies. */
export function gateRowVerdict(row) {
  if (!row || row.staleEds) return null;
  if (row.pass || ('passWithOverride' in row ? row.passWithOverride : row.override)) return true;
  if (row.pct != null) return false;
  const failed = Array.isArray(row.failing)
    ? row.failing.some((c) => c !== 'capture' && c !== 'probe')
    : [row.clipPass, row.contentPass, row.unitPass].includes(false);
  return failed ? false : null;
}

/** A page can have independent live and preview results at the same width. */
export const gateTarget = (width, origin) => origin ? width + 'px on ' + origin : String(width);

/** Store the last decisive check for one page at each width and origin. */
export function recordGate(targets, width, hit) {
  const { row, at } = hit;
  const key = gateTarget(width, row.edsOrigin);
  const last = targets.get(key);
  if (last && at < (last.stale || last.measured).at) return false;
  if (!row.staleEds && row.measurementId && last?.stale?.row.measurementId === row.measurementId) {
    return false;
  }
  if (row.staleEds) targets.set(key, { measured: last?.measured, stale: hit });
  else if (row.pct != null && !row.probeErrors?.length) targets.set(key, { measured: hit });
  else if (row.edsOrigin && !last?.stale && gateRowVerdict(last?.measured?.row) === true) {
    const stale = { ...hit, row: { ...row, pass: null, pct: null, staleEds: true } };
    targets.set(key, { measured: last.measured, stale });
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
