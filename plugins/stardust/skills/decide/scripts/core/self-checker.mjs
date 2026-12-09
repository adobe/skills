import { DECISION_FLAGS } from './rule-engine.mjs';
import { buildPageCorpus, isGenericName, normalizeCorpusText } from './value-patterns.mjs';

function collectLeafValues(value, output = []) {
  if (value === undefined || value === null) {
    return output;
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    const text = String(value).trim();
    if (text !== '') {
      output.push(text);
    }
    return output;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectLeafValues(item, output);
    }
    return output;
  }
  if (typeof value === 'object') {
    for (const entryValue of Object.values(value)) {
      collectLeafValues(entryValue, output);
    }
  }
  return output;
}

export class UsageAggregator {
  summarize(entries = []) {
    const byAnswerer = {};
    const totals = { calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, durationMs: 0 };

    for (const entry of entries) {
      const answerer = entry.answerer || 'unknown';
      const bucket = byAnswerer[answerer] || {
        calls: 0,
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        durationMs: 0,
      };
      const inputTokens = Number(entry.inputTokens || 0);
      const outputTokens = Number(entry.outputTokens || 0);
      const costUsd = Number(entry.costUsd || 0);
      const durationMs = Number(entry.durationMs || 0);

      bucket.calls += 1;
      bucket.inputTokens += inputTokens;
      bucket.outputTokens += outputTokens;
      bucket.costUsd = Number((bucket.costUsd + costUsd).toFixed(6));
      bucket.durationMs += durationMs;
      byAnswerer[answerer] = bucket;

      totals.calls += 1;
      totals.inputTokens += inputTokens;
      totals.outputTokens += outputTokens;
      totals.costUsd = Number((totals.costUsd + costUsd).toFixed(6));
      totals.durationMs += durationMs;
    }

    return { totals, byAnswerer };
  }
}

export class SelfChecker {
  check({
    facts = {},
    groups = {},
    decisions = {},
    manifest = {},
    schemasByType = new Map(),
    documentsByKey = new Map(),
  }) {
    const validation = this.checkValidation(manifest);
    const valueParity = this.checkValueParity(facts, documentsByKey);
    const fillRate = this.checkFillRates(schemasByType, documentsByKey);
    const genericNames = this.checkGenericNames(schemasByType);
    const coverage = this.checkCoverage(facts, groups, decisions);
    const evaluatorAgreement = this.checkEvaluatorAgreement(decisions);
    const flags = this.collectFlags(decisions);
    const losses = this.collectLosses(documentsByKey);
    const excludedFields = this.collectExcludedFields(decisions);

    return {
      validation,
      valueParity,
      fillRate,
      genericNames,
      coverage,
      evaluatorAgreement,
      flags,
      losses,
      excludedFields,
    };
  }

  checkValidation(manifest) {
    const schemas = manifest?.schemas || [];
    const documents = manifest?.documents || [];
    const validSchemas = schemas.filter((schema) => schema.valid === true).length;
    const validDocuments = documents.filter((documentEntry) => documentEntry.valid === true).length;
    return {
      validSchemas,
      totalSchemas: schemas.length,
      validDocuments,
      totalDocuments: documents.length,
      allValid: validSchemas === schemas.length && validDocuments === documents.length,
    };
  }

  checkValueParity(facts, documentsByKey) {
    const pageCorpus = buildPageCorpus(facts);
    let totalValues = 0;
    let matchedValues = 0;
    const mismatches = [];

    for (const [documentKey, entry] of documentsByKey.entries()) {
      const sourceSlug = entry.meta?.sourcePageSlug;
      const corpus = sourceSlug ? pageCorpus.get(sourceSlug) || '' : '';
      const data = entry.document?.data || {};
      for (const [fieldKey, fieldValue] of Object.entries(data)) {
        const leaves = collectLeafValues(fieldValue);
        for (const leaf of leaves) {
          totalValues += 1;
          const normalized = normalizeCorpusText(leaf);
          if (normalized.length === 0 || corpus.includes(normalized)) {
            matchedValues += 1;
          } else {
            mismatches.push({ documentKey, fieldKey, sourcePageSlug: sourceSlug, value: leaf });
          }
        }
      }
    }

    const parityRate = totalValues > 0 ? Number((matchedValues / totalValues).toFixed(4)) : 1;
    return { matchedValues, totalValues, parityRate, mismatches };
  }

  checkFillRates(schemasByType, documentsByKey) {
    const byType = {};
    let missingRequiredCount = 0;
    const docsByType = new Map();

    for (const [docKey, entry] of documentsByKey.entries()) {
      const typeName = docKey.split('/')[0];
      const list = docsByType.get(typeName) || [];
      list.push(entry);
      docsByType.set(typeName, list);
      missingRequiredCount += (entry.meta?.missingRequiredFields || []).length;
    }

    for (const [typeName, schema] of schemasByType.entries()) {
      const properties = Object.keys(schema?.properties?.data?.properties || {});
      const docs = docsByType.get(typeName) || [];
      const rates = {};
      for (const fieldKey of properties) {
        const filled = docs.filter((entry) => entry.document?.data?.[fieldKey] !== undefined).length;
        rates[fieldKey] = docs.length > 0 ? Number((filled / docs.length).toFixed(4)) : 0;
      }
      byType[typeName] = rates;
    }

    return { byType, missingRequiredCount };
  }

  checkGenericNames(schemasByType) {
    let totalNames = 0;
    const flaggedNames = [];

    for (const [typeName, schema] of schemasByType.entries()) {
      totalNames += 1;
      if (isGenericName(typeName)) {
        flaggedNames.push({ scope: 'type', name: typeName });
      }
      for (const fieldKey of Object.keys(schema?.properties?.data?.properties || {})) {
        totalNames += 1;
        if (isGenericName(fieldKey)) {
          flaggedNames.push({ scope: 'field', typeName, name: fieldKey });
        }
      }
    }

    const genericRate = totalNames > 0 ? Number((flaggedNames.length / totalNames).toFixed(4)) : 0;
    return {
      genericCount: flaggedNames.length,
      totalNames,
      genericRate,
      flaggedNames,
    };
  }

  checkCoverage(facts, groups, decisions) {
    const totalUnits = (facts?.units || []).length;
    const decidedCandidateIds = new Set(
      (decisions?.candidates || [])
        .filter((candidate) => Boolean(candidate.classification))
        .map((candidate) => candidate.candidateId),
    );
    const coveredUnitIds = new Set();
    for (const candidate of groups?.candidates || []) {
      if (!decidedCandidateIds.has(candidate.candidateId)) {
        continue;
      }
      for (const unitId of candidate.unitIds || []) {
        coveredUnitIds.add(unitId);
      }
    }
    const rate = totalUnits > 0 ? Number((coveredUnitIds.size / totalUnits).toFixed(4)) : 1;
    return { coveredUnits: coveredUnitIds.size, totalUnits, rate };
  }

  checkEvaluatorAgreement(decisions) {
    const candidates = decisions?.candidates || [];
    const firstRoundAccepted = candidates.filter((candidate) => {
      const evaluation = candidate.evaluation;
      if (Array.isArray(evaluation?.rounds) && evaluation.rounds.length > 0) {
        return evaluation.rounds[0]?.accepted === true;
      }
      return evaluation?.accepted === true && (evaluation?.reworkRounds || 0) === 0;
    }).length;
    const firstRoundRate = candidates.length > 0
      ? Number((firstRoundAccepted / candidates.length).toFixed(4))
      : 1;
    return {
      firstRoundAccepted,
      totalCandidates: candidates.length,
      firstRoundRate,
    };
  }

  collectFlags(decisions) {
    const items = [];
    let unsureCount = 0;
    let conflictCount = 0;
    let rejectedFallbackCount = 0;

    for (const candidate of decisions?.candidates || []) {
      for (const flag of candidate.flags || []) {
        items.push({ candidateId: candidate.candidateId, ...flag });
        if (flag.kind === DECISION_FLAGS.UNSURE_CHECK) {
          unsureCount += 1;
        } else if (flag.kind === DECISION_FLAGS.CONFLICT) {
          conflictCount += 1;
        } else if (flag.kind === DECISION_FLAGS.REJECTED_DEFAULT_APPLIED) {
          rejectedFallbackCount += 1;
        }
      }
    }

    return {
      total: items.length,
      unsureCount,
      conflictCount,
      rejectedFallbackCount,
      items,
    };
  }

  collectLosses(documentsByKey) {
    const losses = [];
    for (const [docKey, entry] of documentsByKey.entries()) {
      const [schemaName, documentName] = docKey.split('/');
      for (const loss of entry.meta?.losses || []) {
        losses.push({ schemaName, documentName, ...loss });
      }
    }
    return losses;
  }

  collectExcludedFields(decisions) {
    const excluded = [];
    for (const candidate of decisions?.candidates || []) {
      for (const entry of candidate.excludedFields || []) {
        excluded.push({ candidateId: candidate.candidateId, ...entry });
      }
    }
    return excluded;
  }
}

export function runSelfChecks(input) {
  return new SelfChecker().check(input);
}
