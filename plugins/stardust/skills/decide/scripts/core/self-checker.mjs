import { buildPageCorpus, isGenericName, normalizeCorpusText } from './value-patterns.mjs';
import { buildDocumentDaPath } from './da-paths.mjs';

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
        if (flag.kind === 'unsure-check') {
          unsureCount += 1;
        } else if (flag.kind === 'conflict') {
          conflictCount += 1;
        } else if (flag.kind === 'rejected-default-applied') {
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
      const [typeName, slug] = docKey.split('/');
      for (const loss of entry.meta?.losses || []) {
        losses.push({ typeName, slug, ...loss });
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

function pathAndQuery(value) {
  try {
    const url = new URL(value);
    return `${url.pathname}${url.search}`;
  } catch {
    return undefined;
  }
}

function validDocumentKey(typeName, slug) {
  return `${typeName}/${slug}`;
}

function expectedDocumentPath(documentEntry) {
  const pluralName = documentEntry.pluralName || `${documentEntry.typeName}s`;
  return buildDocumentDaPath(pluralName, documentEntry.slug);
}

export class ViewIntegrationChecker {
  check({ facts = {}, manifest = {}, documentsByKey = new Map(), views = {} }) {
    const errors = [];
    if (!views?._provenance || Object.keys(views)[0] !== '_provenance') {
      errors.push('views.json must start with _provenance');
    }
    const validSchemas = new Set(
      (manifest.schemas || []).filter((entry) => entry.valid === true).map((entry) => entry.typeName),
    );
    const documents = (manifest.documents || []).filter(
      (entry) => entry.valid === true && validSchemas.has(entry.typeName),
    );
    const documentByKey = new Map(
      documents.map((entry) => [validDocumentKey(entry.typeName, entry.slug), entry]),
    );
    const unitById = new Map((facts.units || []).map((unit) => [unit.unitId, unit]));
    const listingSignals = new Map(
      (facts.hints?.listingSignals || []).map((signal) => [signal.pageSlug, signal]),
    );
    const pagesBySlug = new Map((facts.pages || []).map((page) => [page.slug, page]));
    const expectedListings = new Map();
    const expectedDetails = new Map();
    if (documentByKey.size === 0) errors.push('manifest has no valid published documents to integrate');

    for (const documentEntry of documents) {
      const key = validDocumentKey(documentEntry.typeName, documentEntry.slug);
      const meta = documentsByKey.get(key)?.meta || {};
      if (!documentsByKey.has(key)) errors.push(`missing generated item document ${key}`);
      if (!Array.isArray(meta.unitIds) || meta.unitIds.length === 0) {
        errors.push(`published document ${key} has no source unit provenance`);
      }
      for (const unitId of meta.unitIds || []) {
        const unit = unitById.get(unitId);
        if (!unit) {
          errors.push(`published document ${key} references missing source unit ${unitId}`);
          continue;
        }
        if (unit.kind === 'repeated-item' && listingSignals.has(unit.pageSlug)) {
          const page = pagesBySlug.get(unit.pageSlug);
          if (page) {
            const expected = expectedListings.get(unit.pageSlug) || { documentKeys: new Set() };
            expected.documentKeys.add(key);
            expectedListings.set(unit.pageSlug, expected);
          }
        }
        if (unit.kind === 'page-detail' && unit.pageUrl) {
          expectedDetails.set(`${key}|${unit.pageUrl}`, { documentEntry, pageUrl: unit.pageUrl });
        }
      }
    }

    const listings = Array.isArray(views.listings) ? views.listings : [];
    const details = Array.isArray(views.details) ? views.details : [];
    if (!Array.isArray(views.listings)) errors.push('views.listings must be an array');
    if (!Array.isArray(views.details)) errors.push('views.details must be an array');

    const seenListings = new Map();
    const seenDetails = new Map();
    const coveredDocuments = new Set();
    const requireString = (value, label) => {
      if (typeof value !== 'string' || value.trim() === '') errors.push(`${label} must be a non-empty string`);
    };
    const checkPathPreserved = (sourceUrl, outputUrl, label) => {
      const sourcePath = pathAndQuery(sourceUrl);
      const outputPath = pathAndQuery(outputUrl);
      if (!sourcePath || !outputPath) {
        errors.push(`${label} sourceUrl and outputUrl must be absolute URLs`);
      } else if (sourcePath !== outputPath) {
        errors.push(`${label} outputUrl must preserve the source path and query`);
      }
    };
    const checkEvidence = (checks, label) => {
      if (!Array.isArray(checks?.evidence) || checks.evidence.length === 0
        || checks.evidence.some((item) => typeof item !== 'string' || item.trim() === '')) {
        errors.push(`${label} requires non-empty verification evidence`);
      }
    };
    const checkImplementation = (refs, label) => {
      if (!Array.isArray(refs) || refs.length === 0
        || refs.some((item) => typeof item !== 'string' || item.trim() === '')) {
        errors.push(`${label} requires at least one implementationRefs entry`);
      }
    };

    for (const [index, listing] of listings.entries()) {
      const label = `listings[${index}]`;
      requireString(listing?.sourcePageSlug, `${label}.sourcePageSlug`);
      requireString(listing?.sourcePageUrl, `${label}.sourcePageUrl`);
      requireString(listing?.outputUrl, `${label}.outputUrl`);
      checkImplementation(listing?.implementationRefs, label);
      checkPathPreserved(listing?.sourcePageUrl, listing?.outputUrl, label);
      const sourcePage = pagesBySlug.get(listing?.sourcePageSlug);
      if (!sourcePage) {
        errors.push(`${label} sourcePageSlug is not in facts.pages`);
      } else if (sourcePage.url !== listing.sourcePageUrl) {
        errors.push(`${label} sourcePageUrl does not match facts.pages`);
      }
      if (seenListings.has(listing?.sourcePageSlug)) errors.push(`${label} duplicates a listing page`);
      seenListings.set(listing?.sourcePageSlug, listing);
      if (!Array.isArray(listing?.items) || listing.items.length === 0) {
        errors.push(`${label}.items must contain at least one published item`);
      }
      const listedDocumentKeys = new Set();
      for (const [itemIndex, item] of (listing?.items || []).entries()) {
        const itemLabel = `${label}.items[${itemIndex}]`;
        const key = validDocumentKey(item?.typeName, item?.slug);
        const documentEntry = documentByKey.get(key);
        if (!documentEntry) {
          errors.push(`${itemLabel} does not reference a valid published document`);
          continue;
        }
        coveredDocuments.add(key);
        listedDocumentKeys.add(key);
        if (item.documentPath !== expectedDocumentPath(documentEntry)) {
          errors.push(`${itemLabel}.documentPath must match published DA path ${expectedDocumentPath(documentEntry)}`);
        }
        const detail = details.find((entry) => entry?.typeName === item.typeName && entry?.slug === item.slug);
        if (detail && item.detailUrl !== detail.outputUrl) {
          errors.push(`${itemLabel}.detailUrl must match the verified detail outputUrl`);
        }
      }
      for (const key of expectedListings.get(listing?.sourcePageSlug)?.documentKeys || []) {
        if (!listedDocumentKeys.has(key)) errors.push(`${label} omits published item ${key} from its source listing`);
      }
      const checks = listing?.checks;
      if (checks?.pageRendered !== true || checks?.linksResolve !== true) {
        errors.push(`${label}.checks must confirm pageRendered and linksResolve`);
      }
      if (!Number.isInteger(checks?.renderedItemCount) || checks.renderedItemCount !== listing?.items?.length) {
        errors.push(`${label}.checks.renderedItemCount must match the mapped item count`);
      }
      checkEvidence(checks, label);
    }

    for (const [index, detail] of details.entries()) {
      const label = `details[${index}]`;
      const key = validDocumentKey(detail?.typeName, detail?.slug);
      const documentEntry = documentByKey.get(key);
      if (!documentEntry) {
        errors.push(`${label} does not reference a valid published document`);
      } else {
        coveredDocuments.add(key);
        if (detail.documentPath !== expectedDocumentPath(documentEntry)) {
          errors.push(`${label}.documentPath must match published DA path ${expectedDocumentPath(documentEntry)}`);
        }
      }
      requireString(detail?.sourcePageUrl, `${label}.sourcePageUrl`);
      requireString(detail?.outputUrl, `${label}.outputUrl`);
      checkImplementation(detail?.implementationRefs, label);
      checkPathPreserved(detail?.sourcePageUrl, detail?.outputUrl, label);
      if (seenDetails.has(`${key}|${detail?.sourcePageUrl}`)) errors.push(`${label} duplicates a detail page`);
      seenDetails.set(`${key}|${detail?.sourcePageUrl}`, detail);
      const checks = detail?.checks;
      if (checks?.pageRendered !== true || checks?.contentMatches !== true || checks?.canonicalMatches !== true) {
        errors.push(`${label}.checks must confirm pageRendered, contentMatches and canonicalMatches`);
      }
      checkEvidence(checks, label);
    }

    for (const [pageSlug] of expectedListings) {
      if (!seenListings.has(pageSlug)) errors.push(`missing listing integration for source page ${pageSlug}`);
    }
    for (const [key, expected] of expectedDetails) {
      const detail = seenDetails.get(key);
      if (!detail) {
        errors.push(`missing detail integration for ${key.replace('|', ' at ')}`);
      } else if (detail.sourcePageUrl !== expected.pageUrl) {
        errors.push(`detail integration for ${key.replace('|', ' at ')} has the wrong source URL`);
      }
    }
    for (const key of documentByKey.keys()) {
      if (!coveredDocuments.has(key)) errors.push(`published document ${key} is not wired to a listing or detail view`);
    }

    return {
      valid: errors.length === 0,
      errors,
      validDocumentCount: documentByKey.size,
      listingCount: listings.length,
      detailCount: details.length,
      expectedListingCount: expectedListings.size,
      expectedDetailCount: expectedDetails.size,
      coveredDocumentCount: coveredDocuments.size,
    };
  }
}

export function runSelfChecks(input) {
  return new SelfChecker().check(input);
}
