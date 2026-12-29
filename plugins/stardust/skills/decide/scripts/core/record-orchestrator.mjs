import { RuleEngine } from './rule-engine.mjs';

export class DecisionRecorder {
  constructor({ profile, artifactValidator }) {
    this.profile = profile;
    this.artifactValidator = artifactValidator;
    this.ruleEngine = new RuleEngine({
      rules: profile.rules,
      positiveClassification: profile.positiveClassification,
      fallbackDefaults: profile.fallbackDefaults || {},
    });
  }

  validateProposal({ facts, measures, proposal }) {
    return this.profile.validator.validate({ facts, measures, proposal });
  }

  async recordAll({ facts, measures, proposal, evaluation, priorDecisions }) {
    const evidenceById = new Map((facts.evidence || []).map((entry) => [entry.id, entry]));
    const unitById = new Map((facts.units || []).map((unit) => [unit.unitId, unit]));
    const measuresById = new Map((measures.candidates || []).map((entry) => [entry.candidateId, entry]));
    const evaluationById = new Map((evaluation?.candidates || []).map((entry) => [entry.candidateId, entry]));
    const priorById = new Map((priorDecisions?.candidates || []).map((entry) => [entry.candidateId, entry]));

    const decisionRecords = [];
    const schemaOutputs = [];
    const documentOutputs = [];
    const manifestSchemas = [];
    const manifestDocuments = [];

    for (const proposed of proposal.candidates) {
      const candidateMeasures = measuresById.get(proposed.candidateId);
      const candidateEvaluation = evaluationById.get(proposed.candidateId) || {
        accepted: true,
        reworkRounds: 0,
        rounds: [{ round: 0, accepted: true, rejectedAnswers: [] }],
        rejectedAnswers: [],
      };
      const priorDecision = priorById.get(proposed.candidateId);

      const decision = this.ruleEngine.evaluateCandidate({
        candidateId: proposed.candidateId,
        measures: candidateMeasures,
        answers: proposed.answers,
        fieldChecks: proposed.fieldChecks || [],
        proposedFields: proposed.fields || [],
        evaluation: candidateEvaluation,
        priorDecision,
        evidenceById,
      });

      const recordEntry = {
        candidateId: proposed.candidateId,
        profile: this.profile.name,
        classification: decision.classification,
        decidingRule: decision.decidingRule,
        reason: decision.reason,
        hint: decision.hint,
        isSingleton: decision.isSingleton,
        ruleTrace: decision.ruleTrace || [],
        signalLayers: decision.signalLayers || [],
        answers: proposed.answers,
        fields: proposed.fields || [],
        confidence: decision.confidence,
        alternatives: Object.fromEntries(
          Object.entries(proposed.answers || {}).map(([key, answer]) => [key, answer?.alternatives || []]),
        ),
        evaluation: candidateEvaluation,
        flags: decision.flags,
        excludedFields: decision.excludedFields,
        relations: [],
        changedBy: decision.changedBy,
      };

      if (
        decision.classification === this.profile.positiveClassification
        && this.profile.artifactBuilder
      ) {
        const built = await this.profile.artifactBuilder.buildForCandidate({
          candidateId: proposed.candidateId,
          decision,
          proposed,
          candidateMeasures,
          unitById,
          artifactValidator: this.artifactValidator,
        });
        if (built !== undefined) {
          recordEntry.relations = built.relations || [];
          schemaOutputs.push(...(built.schemaOutputs || []));
          documentOutputs.push(...(built.documentOutputs || []));
          manifestSchemas.push(...(built.manifestSchemas || []));
          manifestDocuments.push(...(built.manifestDocuments || []));
        }
      }

      decisionRecords.push(recordEntry);
    }

    return {
      decisions: { profile: this.profile.name, candidates: decisionRecords },
      manifest: { profile: this.profile.name, schemas: manifestSchemas, documents: manifestDocuments },
      schemaOutputs,
      documentOutputs,
    };
  }
}
