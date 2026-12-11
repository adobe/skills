import {
  BOOLEAN_PATTERN,
  FILE_EXTENSION_PATTERN,
  INTEGER_PATTERN,
  ISO_DATETIME_PATTERN,
  NUMBER_PATTERN,
  TIME_PATTERN,
  URL_PATTERN,
  normalizeIsoDate,
} from './value-patterns.mjs';

const SAMPLE_LIMIT = 3;
const LONG_TEXT_THRESHOLD = 160;
const MIN_REPEATED_PAGES = 2;
const VALID_MATCH_RELATIONSHIPS = new Set(['same-item', 'different-item', 'unsure']);

const INLINE_IMAGE_TAG_PATTERN = /<img\b/i;
const INLINE_ANCHOR_HREF_PATTERN = /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi;
const INLINE_COMPLEX_BLOCK_PATTERN = /<(?:table|iframe|form|embed|object|canvas)\b/i;

class DisjointSet {
  constructor(items) {
    this.parentByItem = new Map();
    for (const item of items) {
      this.parentByItem.set(item, item);
    }
  }

  find(item) {
    let root = item;
    while (this.parentByItem.get(root) !== root) {
      root = this.parentByItem.get(root);
    }
    let current = item;
    while (current !== root) {
      const next = this.parentByItem.get(current);
      this.parentByItem.set(current, root);
      current = next;
    }
    return root;
  }

  union(left, right) {
    if (!this.parentByItem.has(left) || !this.parentByItem.has(right)) {
      return;
    }
    const leftRoot = this.find(left);
    const rightRoot = this.find(right);
    if (leftRoot !== rightRoot) {
      this.parentByItem.set(rightRoot, leftRoot);
    }
  }
}

export class GroupClaimVerifier {
  verify(facts, groups) {
    const errors = [];
    const unitById = new Map((facts.units || []).map((unit) => [unit.unitId, unit]));
    const evidenceIds = new Set((facts.evidence || []).map((entry) => entry.id));

    if (!groups || !Array.isArray(groups.candidates)) {
      return { valid: false, errors: ['groups.candidates must be an array'] };
    }

    const seenCandidateIds = new Set();
    for (const candidate of groups.candidates) {
      if (!candidate.candidateId || typeof candidate.candidateId !== 'string') {
        errors.push('Every candidate must have a non-empty string candidateId');
        continue;
      }
      if (seenCandidateIds.has(candidate.candidateId)) {
        errors.push(`Duplicate candidateId "${candidate.candidateId}"`);
      }
      seenCandidateIds.add(candidate.candidateId);

      if (!Array.isArray(candidate.unitIds) || candidate.unitIds.length === 0) {
        errors.push(`Candidate "${candidate.candidateId}" must list at least one unitId`);
      } else {
        for (const unitId of candidate.unitIds) {
          if (!unitById.has(unitId)) {
            errors.push(`Candidate "${candidate.candidateId}" references unknown unitId "${unitId}"`);
          }
        }
      }

      for (const evidenceId of candidate.evidenceIds || []) {
        if (!evidenceIds.has(evidenceId)) {
          errors.push(`Candidate "${candidate.candidateId}" references unknown evidenceId "${evidenceId}"`);
        }
      }
    }

    for (const match of groups.sameItemMatches || []) {
      if (!unitById.has(match.sourceUnitId)) {
        errors.push(`sameItemMatches references unknown sourceUnitId "${match.sourceUnitId}"`);
      }
      if (!unitById.has(match.targetUnitId)) {
        errors.push(`sameItemMatches references unknown targetUnitId "${match.targetUnitId}"`);
      }
      if (!VALID_MATCH_RELATIONSHIPS.has(match.relationship)) {
        errors.push(`Invalid match relationship "${match.relationship}" between "${match.sourceUnitId}" and "${match.targetUnitId}"`);
      }
      for (const evidenceId of match.evidenceIds || []) {
        if (!evidenceIds.has(evidenceId)) {
          errors.push(`sameItemMatches references unknown evidenceId "${evidenceId}"`);
        }
      }
    }

    return { valid: errors.length === 0, errors };
  }
}

export class ItemDeduplicator {
  deduplicate(candidateUnits, confirmedMatches) {
    const unitIds = candidateUnits.map((unit) => unit.unitId);
    const unitById = new Map(candidateUnits.map((unit) => [unit.unitId, unit]));
    const disjointSet = new DisjointSet(unitIds);

    for (const match of confirmedMatches) {
      if (match.relationship === 'same-item') {
        disjointSet.union(match.sourceUnitId, match.targetUnitId);
      }
    }

    const clusters = new Map();
    for (const unitId of unitIds) {
      const root = disjointSet.find(unitId);
      const list = clusters.get(root) || [];
      list.push(unitById.get(unitId));
      clusters.set(root, list);
    }

    const canonicalItems = [];
    let itemIndex = 0;
    for (const clusterUnits of clusters.values()) {
      itemIndex += 1;
      const orderedUnits = this.orderClusterUnits(clusterUnits);
      const mergedSlots = this.mergeClusterSlots(orderedUnits);
      const pageSlugs = [...new Set(orderedUnits.map((unit) => unit.pageSlug))];
      const detailUnit = orderedUnits.find((unit) => unit.kind === 'page-detail');
      canonicalItems.push({
        itemIndex,
        unitIds: orderedUnits.map((unit) => unit.unitId),
        pageSlugs,
        detailPageSlug: detailUnit?.pageSlug,
        detailPageUrl: detailUnit?.pageUrl,
        slotsById: mergedSlots,
      });
    }
    return canonicalItems;
  }

  orderClusterUnits(clusterUnits) {
    return [...clusterUnits].sort((left, right) => {
      const leftRank = left.kind === 'page-detail' ? 0 : 1;
      const rightRank = right.kind === 'page-detail' ? 0 : 1;
      return leftRank - rightRank;
    });
  }

  mergeClusterSlots(orderedUnits) {
    const merged = new Map();
    for (const unit of orderedUnits) {
      for (const slot of unit.slots || []) {
        if (!merged.has(slot.slotId)) {
          merged.set(slot.slotId, slot);
        }
      }
    }
    return merged;
  }
}

export class SlotMetricsCalculator {
  calculate(canonicalItems) {
    const slotIds = new Set();
    for (const item of canonicalItems) {
      for (const slotId of item.slotsById.keys()) {
        slotIds.add(slotId);
      }
    }

    const itemCount = canonicalItems.length;
    const metrics = [];

    for (const slotId of [...slotIds].sort()) {
      const occurrences = [];
      for (const item of canonicalItems) {
        const slot = item.slotsById.get(slotId);
        if (slot !== undefined) {
          occurrences.push(slot);
        }
      }
      const distinctValues = [];
      const seenNormalized = new Set();
      for (const slot of occurrences) {
        const sampleValue = Array.isArray(slot.values) ? slot.values : slot.value;
        const normalized = Array.isArray(sampleValue)
          ? sampleValue.map((entry) => String(entry || '').trim().toLowerCase()).join('|')
          : String(sampleValue || '').trim().toLowerCase();
        if (normalized !== '' && !seenNormalized.has(normalized)) {
          seenNormalized.add(normalized);
          distinctValues.push(sampleValue);
        }
      }

      const primaryRole = occurrences[0]?.role || 'text';
      const distinctHrefs = this.collectDistinctHrefs(primaryRole, occurrences);
      const hrefsVary = primaryRole === 'link' && distinctHrefs.length > 1;
      const fillRate = itemCount > 0 ? Number((occurrences.length / itemCount).toFixed(4)) : 0;
      const varies = hrefsVary || distinctValues.length > 1;
      const inferredValueShape = hrefsVary
        ? 'url'
        : this.inferValueShape(primaryRole, occurrences);
      const samples = hrefsVary
        ? distinctHrefs.slice(0, SAMPLE_LIMIT)
        : distinctValues.slice(0, SAMPLE_LIMIT);

      metrics.push({
        slotId,
        role: primaryRole,
        presentCount: occurrences.length,
        itemCount,
        fillRate,
        distinctValueCount: hrefsVary ? distinctHrefs.length : distinctValues.length,
        varies,
        inferredValueShape,
        samples,
      });
    }

    return metrics;
  }

  collectDistinctHrefs(primaryRole, occurrences) {
    if (primaryRole !== 'link') {
      return [];
    }
    const distinct = [];
    const seen = new Set();
    for (const slot of occurrences) {
      const href = typeof slot.href === 'string' ? slot.href.trim() : '';
      const normalized = href.toLowerCase();
      if (normalized !== '' && !seen.has(normalized)) {
        seen.add(normalized);
        distinct.push(href);
      }
    }
    return distinct;
  }

  inferValueShape(role, occurrences) {
    if (role === 'tag-list' || occurrences.some((slot) => Array.isArray(slot.values))) {
      return 'string-list';
    }
    if (role === 'body') {
      return 'rich-text';
    }
    if (role === 'image') {
      return 'image';
    }
    if (role === 'file') {
      return 'file';
    }
    const values = occurrences.map((slot) => String(slot.value || '').trim()).filter(Boolean);
    if (values.length === 0) {
      return 'string';
    }
    if (values.every((value) => ISO_DATETIME_PATTERN.test(value))) {
      return 'date-time';
    }
    if (values.every((value) => normalizeIsoDate(value) !== undefined)) {
      return 'date';
    }
    if (values.every((value) => TIME_PATTERN.test(value))) {
      return 'time';
    }
    if (values.every((value) => INTEGER_PATTERN.test(value))) {
      return 'integer';
    }
    if (values.every((value) => NUMBER_PATTERN.test(value))) {
      return 'number';
    }
    if (values.every((value) => BOOLEAN_PATTERN.test(value))) {
      return 'boolean';
    }
    if (values.every((value) => URL_PATTERN.test(value))) {
      return 'url';
    }
    if (occurrences.some((slot) => typeof slot.rawHtml === 'string' && /<(?:a|ul|ol|strong|em|p)\b/i.test(slot.rawHtml))) {
      return 'rich-text';
    }
    if (values.some((value) => value.length > LONG_TEXT_THRESHOLD)) {
      return 'long-text';
    }
    return 'string';
  }
}

export class ReuseSignalEvaluator {
  evaluate({ candidateUnits, canonicalItems, confirmedMatches, facts }) {
    const reasons = [];
    const candidateUnitIds = new Set(candidateUnits.map((unit) => unit.unitId));
    const unitById = new Map((facts.units || []).map((unit) => [unit.unitId, unit]));

    const hasCrossPageMatch = confirmedMatches.some((match) => {
      if (match.relationship !== 'same-item') {
        return false;
      }
      if (!candidateUnitIds.has(match.sourceUnitId) && !candidateUnitIds.has(match.targetUnitId)) {
        return false;
      }
      const sourceUnit = unitById.get(match.sourceUnitId);
      const targetUnit = unitById.get(match.targetUnitId);
      return sourceUnit !== undefined
        && targetUnit !== undefined
        && sourceUnit.pageSlug !== targetUnit.pageSlug;
    });
    if (hasCrossPageMatch) {
      reasons.push('same-item-across-pages');
    }

    const hasRepeatedItemAcrossPages = canonicalItems.some((item) => item.pageSlugs.length >= MIN_REPEATED_PAGES);
    if (hasRepeatedItemAcrossPages && !reasons.includes('same-item-across-pages')) {
      reasons.push('repeated-across-pages');
    }

    const candidatePages = new Set(candidateUnits.map((unit) => unit.pageSlug));
    const hasListingSignal = (facts.hints?.listingSignals || []).some(
      (signal) => candidatePages.has(signal.pageSlug)
        && (signal.hasPagination || signal.hasFilters || signal.repeatedGroups > 0),
    );
    if (hasListingSignal && candidateUnits.some((unit) => unit.kind === 'repeated-item')) {
      reasons.push('listing-page-signal');
    }

    const hasFeed = (facts.hints?.feeds || []).length > 0;
    const hasMatchingUrlPattern = (facts.hints?.urlPatterns || []).some(
      (pattern) => pattern.slugs.some((slug) => candidatePages.has(slug)),
    );
    if (hasFeed && hasMatchingUrlPattern) {
      reasons.push('feed-signal');
    }

    return {
      shownOutsidePage: reasons.length > 0,
      reuseReasons: reasons,
    };
  }
}

export class BodyShapeSummarizer {
  hasInlineFileLink(rawHtml) {
    INLINE_ANCHOR_HREF_PATTERN.lastIndex = 0;
    let match = INLINE_ANCHOR_HREF_PATTERN.exec(rawHtml);
    while (match !== null) {
      if (FILE_EXTENSION_PATTERN.test(match[1])) {
        return true;
      }
      match = INLINE_ANCHOR_HREF_PATTERN.exec(rawHtml);
    }
    return false;
  }

  summarize(canonicalItems) {
    let itemsWithBody = 0;
    let itemsWithInlineImages = 0;
    let itemsWithInlineFiles = 0;
    let itemsWithTablesOrWidgets = 0;

    for (const item of canonicalItems) {
      const bodySlots = [...item.slotsById.values()].filter((slot) => slot.role === 'body');
      if (bodySlots.length === 0) {
        continue;
      }
      itemsWithBody += 1;
      const combinedHtml = bodySlots.map((slot) => String(slot.rawHtml || slot.value || '')).join('\n');
      if (INLINE_IMAGE_TAG_PATTERN.test(combinedHtml)) {
        itemsWithInlineImages += 1;
      }
      if (this.hasInlineFileLink(combinedHtml)) {
        itemsWithInlineFiles += 1;
      }
      if (INLINE_COMPLEX_BLOCK_PATTERN.test(combinedHtml)) {
        itemsWithTablesOrWidgets += 1;
      }
    }

    return {
      itemsWithBody,
      itemsWithInlineImages,
      itemsWithInlineFiles,
      itemsWithTablesOrWidgets,
    };
  }
}

export class GroupMeasurer {
  constructor({
    claimVerifier = new GroupClaimVerifier(),
    itemDeduplicator = new ItemDeduplicator(),
    slotMetricsCalculator = new SlotMetricsCalculator(),
    reuseSignalEvaluator = new ReuseSignalEvaluator(),
    bodyShapeSummarizer = new BodyShapeSummarizer(),
  } = {}) {
    this.claimVerifier = claimVerifier;
    this.itemDeduplicator = itemDeduplicator;
    this.slotMetricsCalculator = slotMetricsCalculator;
    this.reuseSignalEvaluator = reuseSignalEvaluator;
    this.bodyShapeSummarizer = bodyShapeSummarizer;
  }

  measure(facts, groups) {
    const verification = this.claimVerifier.verify(facts, groups);
    if (!verification.valid) {
      return {
        valid: false,
        errors: verification.errors,
        candidates: [],
      };
    }

    const unitById = new Map((facts.units || []).map((unit) => [unit.unitId, unit]));
    const sameItemMatches = groups.sameItemMatches || [];
    const measuredCandidates = [];

    for (const candidate of groups.candidates) {
      const candidateUnits = candidate.unitIds.map((unitId) => unitById.get(unitId));
      const candidateUnitSet = new Set(candidate.unitIds);
      const relevantMatches = sameItemMatches.filter(
        (match) => candidateUnitSet.has(match.sourceUnitId) && candidateUnitSet.has(match.targetUnitId),
      );
      const canonicalItems = this.itemDeduplicator.deduplicate(candidateUnits, relevantMatches);
      const slots = this.slotMetricsCalculator.calculate(canonicalItems);
      const bodyShapes = this.bodyShapeSummarizer.summarize(canonicalItems);
      const reuse = this.reuseSignalEvaluator.evaluate({
        candidateUnits,
        canonicalItems,
        confirmedMatches: sameItemMatches,
        facts,
      });

      const distinctPageSlugs = [...new Set(candidateUnits.map((unit) => unit.pageSlug))];
      const externalItemCount = Number.isInteger(candidate.externalItemCount)
        ? candidate.externalItemCount
        : 0;
      const capturedItemCount = canonicalItems.length;
      const totalItemCount = Math.max(capturedItemCount, externalItemCount);

      measuredCandidates.push({
        candidateId: candidate.candidateId,
        unitCount: candidateUnits.length,
        capturedItemCount,
        externalItemCount,
        totalItemCount,
        distinctPageCount: distinctPageSlugs.length,
        pageSlugs: distinctPageSlugs,
        shownOutsidePage: reuse.shownOutsidePage,
        reuseReasons: reuse.reuseReasons,
        bodyShapes,
        evidenceIds: candidate.evidenceIds || [],
        items: canonicalItems.map((item) => {
          const record = {
            itemIndex: item.itemIndex,
            unitIds: item.unitIds,
            pageSlugs: item.pageSlugs,
          };
          if (item.detailPageSlug !== undefined) {
            record.detailPageSlug = item.detailPageSlug;
          }
          if (item.detailPageUrl !== undefined) {
            record.detailPageUrl = item.detailPageUrl;
          }
          return record;
        }),
        slots,
      });
    }

    return {
      valid: true,
      errors: [],
      candidates: measuredCandidates,
    };
  }
}

export function measureGroups(facts, groups) {
  return new GroupMeasurer().measure(facts, groups);
}
