/**
 * skills/stardust/scripts/lib/publish.mjs — owns the reskin publish rule: which migrated pages may be published.
 * Pure, no I/O: the caller reads stardust/state.json and stardust/reskin/ledger.json and fails closed when it cannot.
 *
 * Under state.json flow "reskin" a page publishes only when its own sibling gate on migrate's output is gated
 * (ledger pages.<slug>.migratedStatus, written by reskin-ledger.mjs record --stage migrated; failing and held do not)
 * AND its type's archetype is gated (ledger handoff.<type>.archetype, pages.<archetype>.status). It is replica's rule:
 * no page of a type ships before its archetype is proven, and none ships with its own gate failing. An untyped page
 * answers to its own gate only. Other flows, and slugs that are not state pages (chrome, a coverage --new row), are not
 * judged here. Consumers: reskin-preflight --publish, rollout update-coverage and done-check, deploy deploy-batch (live).
 */
export function reskinPublishable(ledger, state, slug) {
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
  if (!page.type) return { ok: true, reason: 'sibling gate gated' };
  const arch = ledger.handoff?.[page.type]?.archetype;
  if (!arch) return { ok: false, reason: `no archetype for type ${page.type}` };
  const st = ledger.pages[arch]?.status;
  if (st !== 'gated') return { ok: false, reason: `archetype ${arch} of type ${page.type} is ${st || 'not recorded'}` };
  return { ok: true, reason: 'sibling gate and archetype gated' };
}
