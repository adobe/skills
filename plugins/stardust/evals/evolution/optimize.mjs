import { DIAGNOSTICS, POLICY, propose } from './pilot.mjs';
import { evidenceLabel, quality, regressionReasons } from './evidence.mjs';

export async function optimize({ baseline, scenarios, models, judge, evaluate, preference }) {
  const state = {
    baseline,
    candidates: [],
    generations: [],
    pending: [],
    recommendation: null,
  };
  const [development, ...heldOut] = scenarios;
  const attempts = new Set();
  const gains = { explicit: 0, compact: 0 };

  async function collect(variant, suite) {
    const groups = [];
    for (const scenario of suite) {
      for (const model of models) {
        const runs = await Promise.all(Array.from({ length: POLICY.repeats }, (_, index) =>
          evaluate(variant, scenario, model, index + 1)));
        if (runs.includes(null)) {
          state.pending.push({
            variant: variant.id,
            scenario: scenario.name,
            model,
            label: evidenceLabel(variant, model, judge),
            missing: runs.flatMap((run, index) => (run === null ? [index + 1] : [])),
          });
        } else {
          groups.push({ scenario: scenario.name, model, runs });
        }
      }
    }
    return groups.length === suite.length * models.length ? groups : null;
  }

  baseline.development = await collect(baseline, [development]);
  if (state.pending.length) return state;

  let parent = baseline;
  for (let generation = 1; generation <= POLICY.generations; generation += 1) {
    const diagnoses = Object.entries(DIAGNOSTICS).map(([id, { criterion, description }]) => ({
      id,
      criterion,
      description,
      failures: parent.development.flatMap(({ runs }) => runs)
        .filter(({ criteria }) => criteria[criterion] === false).length,
    })).filter(({ id, failures }) => failures > 0 && !attempts.has(id))
      .sort((a, b) => b.failures - a.failures || Number(b.id === preference) - Number(a.id === preference));

    if (diagnoses.length === 0) break;
    const [diagnosis] = diagnoses;
    attempts.add(diagnosis.id);
    const profile = Object.entries(gains).sort((a, b) => b[1] - a[1]);
    const patterns = profile.slice(0, generation === 1 ? 2 : 1).map(([pattern]) => pattern);
    const generated = patterns.map((pattern) => propose(parent, generation, diagnosis.id, pattern));
    const record = {
      number: generation,
      parent: parent.id,
      diagnoses,
      explored: generated.map(({ id }) => id),
      strategy: { version: generation, priorGains: { ...gains }, patterns },
      selectedParent: null,
    };
    state.generations.push(record);
    state.candidates.push(...generated);

    for (const candidate of generated) {
      candidate.development = await collect(candidate, [development]);
    }
    if (state.pending.length) return state;

    let largestGain = 0;
    let leader = parent;
    for (const candidate of generated) {
      const gain = quality(candidate.development) - quality(parent.development);
      gains[candidate.pattern] += gain;
      if (gain > largestGain) {
        largestGain = gain;
        leader = candidate;
      }
    }
    record.selectedParent = leader.id;
    record.strategy.observedGains = { ...gains };
    parent = leader;
  }

  if (state.candidates.length === 0) return state;

  // Complete the search before reading any held-out evidence. Regression
  // outcomes can change the recommendation, never the proposal strategy.
  baseline.heldOut = await collect(baseline, heldOut);
  for (const candidate of state.candidates) {
    candidate.heldOut = await collect(candidate, heldOut);
  }
  if (state.pending.length) return state;

  for (const candidate of state.candidates) {
    candidate.reasons = regressionReasons(baseline, candidate);
  }
  const eligible = state.candidates.filter(({ reasons }) => reasons.length === 0)
    .sort((a, b) => quality(b.development) - quality(a.development) || a.tokens - b.tokens);
  state.recommendation = eligible[0]?.id ?? null;
  return state;
}
