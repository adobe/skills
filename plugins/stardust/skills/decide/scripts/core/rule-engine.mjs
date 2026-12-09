export const MAX_EVALUATOR_REWORK_ROUNDS = 2;
export const HIGH_CONFIDENCE_LAYER_COUNT = 3;
export const MEDIUM_CONFIDENCE_LAYER_COUNT = 2;

export const DECISION_FLAGS = Object.freeze({
  UNSURE_CHECK: 'unsure-check',
  CONFLICT: 'conflict',
  REJECTED_DEFAULT_APPLIED: 'rejected-default-applied',
});

export class FallbackAnswerResolver {
  constructor({
    fallbackDefaults = {},
    maxReworkRounds = MAX_EVALUATOR_REWORK_ROUNDS,
  } = {}) {
    this.fallbackDefaults = { ...fallbackDefaults };
    this.maxReworkRounds = maxReworkRounds;
  }

  resolveReworkRounds(evaluation) {
    if (Array.isArray(evaluation?.rounds) && evaluation.rounds.length > 0) {
      return Math.max(evaluation.rounds.length - 1, evaluation.reworkRounds ?? 0);
    }
    return evaluation?.reworkRounds ?? 0;
  }

  resolveRejectedAnswers(evaluation) {
    if (Array.isArray(evaluation?.rounds) && evaluation.rounds.length > 0) {
      const latestRound = evaluation.rounds[evaluation.rounds.length - 1];
      if (Array.isArray(latestRound?.rejectedAnswers)) {
        return latestRound.rejectedAnswers;
      }
    }
    return evaluation?.rejectedAnswers || [];
  }

  resolveAccepted(evaluation) {
    if (Array.isArray(evaluation?.rounds) && evaluation.rounds.length > 0) {
      const latestRound = evaluation.rounds[evaluation.rounds.length - 1];
      if (typeof latestRound?.accepted === 'boolean') {
        return latestRound.accepted;
      }
    }
    return evaluation?.accepted !== false;
  }

  resolve(answers = {}, evaluation = {}) {
    const effectiveAnswers = { ...answers };
    const fallbackFlags = [];
    let usedFallback = false;

    const evaluatorAccepted = this.resolveAccepted(evaluation);
    const reworkRounds = this.resolveReworkRounds(evaluation);
    const rejectedAnswers = this.resolveRejectedAnswers(evaluation);

    if (!evaluatorAccepted && reworkRounds >= this.maxReworkRounds) {
      const targetQuestions = rejectedAnswers.length > 0
        ? rejectedAnswers.map((entry) => entry.question)
        : Object.keys(this.fallbackDefaults);
      for (const question of targetQuestions) {
        if (question in this.fallbackDefaults) {
          effectiveAnswers[question] = {
            ...(effectiveAnswers[question] || {}),
            value: this.fallbackDefaults[question],
            fallbackApplied: true,
          };
          usedFallback = true;
          fallbackFlags.push({
            kind: DECISION_FLAGS.REJECTED_DEFAULT_APPLIED,
            question,
            detail: `Evaluator rejected "${question}" after ${reworkRounds} rework round(s). The engine applied the default.`,
          });
        }
      }
    }

    return { effectiveAnswers, fallbackFlags, usedFallback, evaluatorAccepted };
  }
}

export class ConfidenceCalculator {
  extractSignalLayers(evidenceIds, evidenceById) {
    const layers = new Set();
    for (const id of evidenceIds || []) {
      const entry = evidenceById?.get(id);
      if (entry?.layer) {
        layers.add(entry.layer);
      }
    }
    return [...layers].sort();
  }

  calculate({ evidenceIds, evidenceById, evaluatorAccepted, usedFallback, hasUnsureOrConflict }) {
    const signalLayers = this.extractSignalLayers(evidenceIds, evidenceById);
    if (!evaluatorAccepted || usedFallback || hasUnsureOrConflict) {
      return { level: 'low', signalLayers };
    }
    if (signalLayers.length >= HIGH_CONFIDENCE_LAYER_COUNT) {
      return { level: 'high', signalLayers };
    }
    if (signalLayers.length === MEDIUM_CONFIDENCE_LAYER_COUNT) {
      return { level: 'medium', signalLayers };
    }
    return { level: 'low', signalLayers };
  }
}

export class HumanOverrideResolver {
  preserveIfPresent(priorDecision) {
    if (!priorDecision || !priorDecision.changedBy || !priorDecision.changedBy.person) {
      return undefined;
    }
    return {
      ...priorDecision,
      classification: priorDecision.classification,
      preservedHumanDecision: true,
    };
  }
}

export class RuleEngine {
  constructor({
    rules = [],
    positiveClassification = 'selected',
    fallbackDefaults = {},
    fallbackResolver,
    confidenceCalculator = new ConfidenceCalculator(),
    humanOverrideResolver = new HumanOverrideResolver(),
  } = {}) {
    this.rules = [...rules];
    this.positiveClassification = positiveClassification;
    this.fallbackResolver = fallbackResolver || new FallbackAnswerResolver({ fallbackDefaults });
    this.confidenceCalculator = confidenceCalculator;
    this.humanOverrideResolver = humanOverrideResolver;
  }

  evaluateCandidate(context) {
    const preserved = this.humanOverrideResolver.preserveIfPresent(context.priorDecision);
    if (preserved !== undefined) {
      return preserved;
    }

    const { effectiveAnswers, fallbackFlags, usedFallback, evaluatorAccepted } = this.fallbackResolver.resolve(
      context.answers,
      context.evaluation,
    );
    const enrichedContext = { ...context, effectiveAnswers };

    const allFlags = [...fallbackFlags];
    const allExcludedFields = [];
    const ruleTrace = [];
    let isSingleton = false;
    let failedResult;

    for (const rule of this.rules) {
      const outcome = rule.evaluate(enrichedContext);
      const traceEntry = {
        ruleName: rule.name,
        passed: Boolean(outcome.passed),
        reason: outcome.reason || '',
        evidenceIds: outcome.evidenceIds || [],
      };
      if (!outcome.passed && outcome.classification !== undefined) {
        traceEntry.classification = outcome.classification;
      }
      ruleTrace.push(traceEntry);

      if (Array.isArray(outcome.flags)) {
        allFlags.push(...outcome.flags);
      }
      if (Array.isArray(outcome.excludedFields)) {
        allExcludedFields.push(...outcome.excludedFields);
      }
      if (outcome.isSingleton) {
        isSingleton = true;
      }
      if (!outcome.passed) {
        failedResult = { ruleName: rule.name, ...outcome };
        break;
      }
    }

    const combinedEvidenceIds = this.collectEvidenceIds(effectiveAnswers);
    const decidingEvidenceIds = failedResult?.evidenceIds?.length > 0
      ? failedResult.evidenceIds
      : combinedEvidenceIds;
    const hasUnsureOrConflict = allFlags.some(
      (flag) => flag.kind === DECISION_FLAGS.UNSURE_CHECK
        || flag.kind === DECISION_FLAGS.CONFLICT
        || flag.kind === DECISION_FLAGS.REJECTED_DEFAULT_APPLIED,
    );

    const classificationScore = this.confidenceCalculator.calculate({
      evidenceIds: decidingEvidenceIds,
      evidenceById: context.evidenceById,
      evaluatorAccepted,
      usedFallback,
      hasUnsureOrConflict,
    });

    const namingScore = this.confidenceCalculator.calculate({
      evidenceIds: effectiveAnswers.typeNaming?.evidenceIds || combinedEvidenceIds,
      evidenceById: context.evidenceById,
      evaluatorAccepted,
      usedFallback,
      hasUnsureOrConflict,
    });

    const fieldConfidences = {};
    for (const field of context.proposedFields || []) {
      fieldConfidences[field.key] = this.confidenceCalculator.calculate({
        evidenceIds: field.evidenceIds || combinedEvidenceIds,
        evidenceById: context.evidenceById,
        evaluatorAccepted,
        usedFallback,
        hasUnsureOrConflict,
      }).level;
    }

    const decision = {
      candidateId: context.candidateId,
      classification: failedResult ? failedResult.classification : this.positiveClassification,
      decidingRule: failedResult ? failedResult.ruleName : 'all-passed',
      reason: failedResult ? failedResult.reason : 'Passed all eligibility checks',
      hint: failedResult ? failedResult.hint : this.positiveClassification,
      isSingleton: failedResult ? false : isSingleton,
      ruleTrace,
      signalLayers: classificationScore.signalLayers,
      confidence: {
        classification: classificationScore.level,
        typeName: namingScore.level,
        fields: fieldConfidences,
      },
      flags: allFlags,
      excludedFields: allExcludedFields,
      effectiveAnswers,
      preservedHumanDecision: false,
    };

    if (failedResult?.policyRule !== undefined) {
      decision.policyRule = failedResult.policyRule;
    }

    return decision;
  }

  collectEvidenceIds(answers) {
    const ids = new Set();
    for (const answer of Object.values(answers || {})) {
      for (const id of answer?.evidenceIds || []) {
        ids.add(id);
      }
    }
    return [...ids];
  }
}
