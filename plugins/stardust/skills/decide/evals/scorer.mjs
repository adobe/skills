import { PROFILE_NAME } from '../scripts/profiles/structured/constants.mjs';

export const FIELD_VALUE_OVERLAP_THRESHOLD = 0.6;
export const TYPE_VALUE_OVERLAP_THRESHOLD = 0.3;

function normalizeScalar(value) {
  if (value === undefined || value === null) {
    return '';
  }
  if (typeof value === 'object' && typeof value.src === 'string') {
    return value.src.trim().toLowerCase();
  }
  return String(value).replace(/\s+/g, ' ').trim().toLowerCase();
}

function collectValueSet(records) {
  const values = new Set();
  for (const record of records) {
    for (const rawValue of Object.values(record || {})) {
      const normalized = normalizeScalar(rawValue);
      if (normalized !== '') {
        values.add(normalized);
      }
    }
  }
  return values;
}

function overlapRatio(expectedSet, actualSet) {
  if (expectedSet.size === 0) {
    return 0;
  }
  let hits = 0;
  for (const value of expectedSet) {
    if (actualSet.has(value)) {
      hits += 1;
    }
  }
  return hits / expectedSet.size;
}

export class DecisionScorer {
  constructor({
    fieldOverlapThreshold = FIELD_VALUE_OVERLAP_THRESHOLD,
    typeOverlapThreshold = TYPE_VALUE_OVERLAP_THRESHOLD,
    positiveClassification = PROFILE_NAME,
  } = {}) {
    this.fieldOverlapThreshold = fieldOverlapThreshold;
    this.typeOverlapThreshold = typeOverlapThreshold;
    this.positiveClassification = positiveClassification;
  }

  scoreRun({ answerKey, actualRun }) {
    const classifications = this.scoreClassifications(
      answerKey.candidates || [],
      actualRun.decisions?.candidates || [],
    );
    const typeMatchResult = this.matchTypesByValues(answerKey.types || [], actualRun.types || []);
    const fields = this.scoreFields(typeMatchResult.pairedTypes, answerKey.types || []);
    const items = this.scoreItems(typeMatchResult.pairedTypes, answerKey.types || []);
    const reuse = this.scoreReuse(actualRun.types || []);

    return {
      classifications,
      types: {
        matchedCount: typeMatchResult.pairedTypes.length,
        expectedCount: (answerKey.types || []).length,
        actualCount: (actualRun.types || []).length,
        matches: typeMatchResult.pairedTypes.map((pair) => ({
          expectedTypeName: pair.expected.expectedTypeName,
          actualTypeName: pair.actual.typeName,
          valueOverlap: Number(pair.overlap.toFixed(4)),
        })),
      },
      fields,
      items,
      reuse,
    };
  }

  scoreClassifications(expectedCandidates, actualCandidates) {
    const actualById = new Map(
      actualCandidates.map((candidate) => [candidate.candidateId, candidate.classification]),
    );
    let correct = 0;
    let truePositives = 0;
    let falsePositives = 0;
    let falseNegatives = 0;

    const isPositive = (value) => value === this.positiveClassification;

    for (const { candidateId, expectedClassification } of expectedCandidates) {
      const actual = actualById.get(candidateId);
      if (actual === expectedClassification) {
        correct += 1;
      }
      if (isPositive(expectedClassification) && isPositive(actual)) {
        truePositives += 1;
      } else if (isPositive(actual)) {
        falsePositives += 1;
      } else if (isPositive(expectedClassification)) {
        falseNegatives += 1;
      }
    }

    const total = expectedCandidates.length;
    const accuracy = total > 0 ? Number((correct / total).toFixed(4)) : 1;
    const precisionDenom = truePositives + falsePositives;
    const recallDenom = truePositives + falseNegatives;
    return {
      correct,
      total,
      accuracy,
      structuredContentPrecision: precisionDenom > 0 ? Number((truePositives / precisionDenom).toFixed(4)) : 1,
      structuredContentRecall: recallDenom > 0 ? Number((truePositives / recallDenom).toFixed(4)) : 1,
    };
  }

  matchTypesByValues(expectedTypes, actualTypes) {
    const pairedTypes = [];
    const usedActualNames = new Set();

    for (const expected of expectedTypes) {
      const expectedValues = collectValueSet((expected.items || []).map((item) => item.values || item));
      let bestMatch;
      let bestOverlap = 0;

      for (const actual of actualTypes) {
        if (usedActualNames.has(actual.typeName)) {
          continue;
        }
        const actualValues = collectValueSet((actual.documents || []).map((entry) => entry.document?.data || {}));
        const ratio = overlapRatio(expectedValues, actualValues);
        if (ratio >= this.typeOverlapThreshold && ratio > bestOverlap) {
          bestOverlap = ratio;
          bestMatch = actual;
        }
      }

      if (bestMatch !== undefined) {
        usedActualNames.add(bestMatch.typeName);
        pairedTypes.push({ expected, actual: bestMatch, overlap: bestOverlap });
      }
    }

    return { pairedTypes };
  }

  scoreFields(pairedTypes, allExpectedTypes) {
    const totalExpectedFields = allExpectedTypes.reduce((sum, type) => sum + (type.fields || []).length, 0);
    let matchedCount = 0;
    let kindMatchedCount = 0;
    const fieldMatches = [];

    for (const { expected, actual } of pairedTypes) {
      const actualFields = actual.fields || [];
      for (const expectedField of expected.fields || []) {
        const expectedValues = new Set(
          (expected.items || [])
            .map((item) => normalizeScalar((item.values || item)[expectedField.name]))
            .filter(Boolean),
        );

        let bestField;
        let bestOverlap = 0;
        for (const actualField of actualFields) {
          const actualValues = new Set(
            (actual.documents || [])
              .map((entry) => normalizeScalar(entry.document?.data?.[actualField.key]))
              .filter(Boolean),
          );
          const ratio = overlapRatio(expectedValues, actualValues);
          if (ratio >= this.fieldOverlapThreshold && ratio > bestOverlap) {
            bestOverlap = ratio;
            bestField = actualField;
          }
        }

        if (bestField !== undefined) {
          matchedCount += 1;
          const kindMatches = bestField.kind === expectedField.kind;
          if (kindMatches) {
            kindMatchedCount += 1;
          }
          fieldMatches.push({
            expectedTypeName: expected.expectedTypeName,
            expectedField: expectedField.name,
            actualField: bestField.key,
            overlap: Number(bestOverlap.toFixed(4)),
            kindMatches,
          });
        }
      }
    }

    return {
      matchedCount,
      expectedCount: totalExpectedFields,
      matchRate: totalExpectedFields > 0 ? Number((matchedCount / totalExpectedFields).toFixed(4)) : 1,
      kindAccuracy: matchedCount > 0 ? Number((kindMatchedCount / matchedCount).toFixed(4)) : 1,
      matches: fieldMatches,
    };
  }

  scoreItems(pairedTypes, allExpectedTypes) {
    const totalExpectedItems = allExpectedTypes.reduce((sum, type) => sum + (type.items || []).length, 0);
    let matchedCount = 0;

    for (const { expected, actual } of pairedTypes) {
      const actualItemSets = (actual.documents || []).map(
        (entry) => collectValueSet([entry.document?.data || {}]),
      );
      for (const expectedItem of expected.items || []) {
        const expectedSet = collectValueSet([expectedItem.values || expectedItem]);
        const matched = actualItemSets.some(
          (actualSet) => overlapRatio(expectedSet, actualSet) >= this.fieldOverlapThreshold,
        );
        if (matched) {
          matchedCount += 1;
        }
      }
    }

    return {
      matchedCount,
      expectedCount: totalExpectedItems,
      matchRate: totalExpectedItems > 0 ? Number((matchedCount / totalExpectedItems).toFixed(4)) : 1,
    };
  }

  scoreReuse(actualTypes) {
    let totalItems = 0;
    let totalAppearances = 0;
    let savedEdits = 0;

    for (const actualType of actualTypes) {
      for (const entry of actualType.documents || []) {
        totalItems += 1;
        const places = Math.max(1, (entry.meta?.unitIds || []).length);
        totalAppearances += places;
        savedEdits += places - 1;
      }
    }

    return { totalItems, totalAppearances, savedEdits };
  }

  extractScoreableTypes(schemasByType, documentsByKey) {
    const types = [];
    for (const [typeName, schema] of schemasByType.entries()) {
      const properties = schema?.properties?.data?.properties || {};
      const fields = Object.entries(properties).map(([key, property]) => {
        let kind = property.format
          || property['x-semantic-type']
          || (property.enum ? 'enum' : property.type || 'string');
        if (property.type === 'array' && property.items?.type === 'string') {
          kind = 'string-list';
        }
        return { key, kind };
      });
      const documents = [];
      for (const [documentKey, entry] of documentsByKey.entries()) {
        if (documentKey.startsWith(`${typeName}/`)) {
          documents.push({ documentName: documentKey.slice(typeName.length + 1), ...entry });
        }
      }
      types.push({ typeName, fields, documents });
    }
    return types;
  }

  computePassAtKStability(decisionRuns) {
    const runs = decisionRuns || [];
    if (runs.length === 0) {
      return { runCount: 0, stableCount: 0, totalCandidates: 0, rate: 1, unstableCandidates: [] };
    }

    const candidateIds = new Set();
    for (const run of runs) {
      for (const candidate of run.candidates || []) {
        candidateIds.add(candidate.candidateId);
      }
    }

    let stableCount = 0;
    const unstableCandidates = [];
    for (const candidateId of [...candidateIds].sort()) {
      const classifications = runs.map((run) => {
        const found = (run.candidates || []).find((entry) => entry.candidateId === candidateId);
        return found?.classification;
      });
      const distinct = new Set(classifications);
      if (distinct.size === 1 && classifications[0] !== undefined) {
        stableCount += 1;
      } else {
        unstableCandidates.push(candidateId);
      }
    }

    const totalCandidates = candidateIds.size;
    return {
      runCount: runs.length,
      stableCount,
      totalCandidates,
      rate: totalCandidates > 0 ? Number((stableCount / totalCandidates).toFixed(4)) : 1,
      unstableCandidates,
    };
  }
}

export function scoreAgainstAnswerKey(input) {
  return new DecisionScorer().scoreRun(input);
}
