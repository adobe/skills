/**
 * skills/stardust/scripts/lib/publish.mjs — owns the reskin publish rule: which migrated pages may be published.
 * Pure, no I/O: the caller reads stardust/state.json and stardust/reskin/ledger.json and fails closed when it cannot.
 *
 * Under state.json flow "reskin" a page publishes only when its own sibling gate on migrate's output is gated
 * (ledger pages.<slug>.migratedStatus, written by reskin-ledger.mjs record --stage migrated; failing and held do not)
 * AND its type's archetype is gated (ledger handoff.<type>.archetype, pages.<archetype>.status). It is replica's rule:
 * no page of a type ships before its archetype is proven, and none ships with its own gate failing. An untyped page
 * answers to its own gate only. Under a Figma donor every page also needs its own preview sanity (ledger
 * pages.<slug>.migratedPreview, written by reskin-publish on upload) PASS for the current code stamp, and a typed page
 * its archetype's local and preview Figma evidence; previewPending (reskin-preflight --publish, and reskin-publish
 * before it measures that preview) skips the own-preview check. Other flows, and slugs that are not state pages
 * (chrome, a coverage --new row), are not judged here. Consumers: reskin-preflight --publish, reskin-publish, rollout
 * update-coverage and done-check.
 */
const passes = (row) => {
  const verdict = typeof row === 'string' ? row : row?.verdict;
  return /^PASS(?:$|[ (])/.test(verdict ?? '') && !/\b[1-9]\d* unserved\b/.test(verdict);
};
// What keeps Figma evidence from passing, or null. NOT CHECKED (no checks) and any excused coverage do not pass.
const figmaGap = (figma, regime) => {
  if (!figma) return 'none recorded';
  if (figma.regime !== regime) return `regime ${figma.regime ?? 'missing'}, not ${regime}`;
  if (!figma.figmaVersion) return 'no Figma version';
  if (figma.coverageExcused !== 0) return `coverage excused ${figma.coverageExcused ?? 'unknown'}`;
  const bad = ['join', 'geometry', 'ramp'].filter((k) => !passes(figma[k]));
  return bad.length ? bad.map((k) => `${k} ${(typeof figma[k] === 'string' ? figma[k] : figma[k]?.verdict) ?? 'not run'}`).join(', ') : null;
};

export function isFigmaReskin(state) {
  const url = state?.designSource?.url ?? '';
  return state?.flow === 'reskin' && (state.designSource?.kind === 'figma' || url === 'figma:redacted'
    || /^https:\/\/(?:www\.)?figma\.com\//i.test(url));
}

export function reskinPublishable(ledger, state, slug, { codeStamp, previewPending = false } = {}) {
  if (state?.flow !== 'reskin') return { ok: true, reason: 'not a reskin run' };
  const page = (state.pages || []).find((p) => p.slug === slug);
  if (!page) return { ok: true, reason: 'not a state page' };
  if (!ledger?.pages) return { ok: false, reason: 'no reskin ledger (stardust/reskin/ledger.json)' };
  const own = ledger.pages[slug]?.migratedStatus;
  if (own !== 'gated') {
    const why = !own ? 'no sibling gate recorded (reskin-ledger.mjs record --stage migrated)'
      : own === 'held' ? `held: ${ledger.pages[slug].migratedHeld?.reason || 'out of fix rounds'}` : `sibling gate ${own}`;
    return { ok: false, reason: why };
  }
  const figmaRequired = isFigmaReskin(state);
  if (!page.type && !figmaRequired) return { ok: true, reason: 'sibling gate gated' };
  // Its own preview sanity, for the current EDS code (a Figma page; skipped while reskin-publish has yet to measure it).
  const ownPreview = () => {
    if (previewPending) return null;
    const mine = ledger.pages[slug].migratedPreview;
    if (mine?.verdict !== 'PASS') return mine ? `own preview sanity ${mine.verdict}` : 'no preview evidence of its own (reskin-publish measures it on upload)';
    if (codeStamp !== undefined && mine.codeStamp !== codeStamp) return 'own preview evidence predates the current EDS code; deploy it again';
    return null;
  };
  // An untyped page has no archetype to answer to: its own gate and its own preview evidence.
  if (!page.type) { const why = ownPreview(); return why ? { ok: false, reason: why } : { ok: true, reason: 'untyped: sibling gate gated, own preview PASS' }; }
  const arch = ledger.handoff?.[page.type]?.archetype;
  if (!arch) return { ok: false, reason: `no archetype for type ${page.type}` };
  const entry = ledger.pages[arch];
  const st = entry?.status;
  if (st !== 'gated') return { ok: false, reason: `archetype ${arch} of type ${page.type} is ${st || 'not recorded'}` };
  if (figmaRequired) {
    const { figma, deployed } = entry.gates ?? {};
    const local = figmaGap(figma, 'local');
    if (local) return { ok: false, reason: `archetype ${arch} needs passing local Figma evidence (${local})` };
    const failing = ['content', 'tokens', 'sanity', 'parity', 'inherited'].filter((key) => !passes(deployed?.[key]));
    const preview = deployed?.regime !== 'preview' ? 'no preview run' : figmaGap(deployed.figma, 'preview')
      ?? (deployed.figma.figmaVersion !== figma.figmaVersion ? 'another design version' : failing.length ? `${failing.join(', ')} not PASS` : null);
    if (preview) return { ok: false, reason: `archetype ${arch} needs passing Figma preview evidence for the same design version (${preview})` };
    if (codeStamp !== undefined && deployed.codeStamp !== codeStamp) {
      return { ok: false, reason: `archetype ${arch} needs new preview evidence after the EDS code changed` };
    }
    const why = ownPreview();
    if (why) return { ok: false, reason: why };
  }
  return { ok: true, reason: 'sibling gate and archetype gated' };
}
