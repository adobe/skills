export const MINIMUM_COLLECTION_ITEMS = 3;
export const MINIMUM_SINGLETON_PAGES = 2;
export const BUILT_IN_POLICY_RULES = new Set([
  'personal-profile',
  'user-comments-or-reviews',
  'legal-text',
]);

export const STRUCTURED_CONTENT_FALLBACK_DEFAULTS = Object.freeze({
  authoredOnSite: 'unsure',
  contentRole: 'unsure',
  policyExclusion: 'unsure',
});

export class SiteAuthorshipRule {
  constructor() {
    this.name = 'site-authorship';
  }

  evaluate(context) {
    const answer = context.effectiveAnswers.authoredOnSite?.value ?? 'unsure';
    const evidenceIds = context.effectiveAnswers.authoredOnSite?.evidenceIds || [];
    const excludedFields = this.collectDynamicFields(context.fieldChecks || []);
    if (answer === 'yes') {
      return {
        passed: true,
        reason: 'Site authors write these values',
        evidenceIds,
        flags: [],
        excludedFields,
      };
    }
    if (answer === 'no') {
      return {
        passed: false,
        classification: 'dynamic',
        hint: 'dynamic',
        reason: 'Another system supplies these values at runtime',
        evidenceIds,
        flags: [],
        excludedFields,
      };
    }
    return {
      passed: false,
      classification: 'dynamic',
      hint: 'dynamic',
      reason: 'Authorship is unsure; default keeps candidate out of structured content',
      evidenceIds,
      flags: [{ kind: 'unsure-check', checkName: this.name, detail: 'Authorship answer is unsure' }],
      excludedFields,
    };
  }

  collectDynamicFields(fieldChecks) {
    const excluded = [];
    for (const fieldCheck of fieldChecks) {
      if (fieldCheck.authoredOnSite === 'no' || fieldCheck.authoredOnSite === 'unsure') {
        excluded.push({
          fieldName: fieldCheck.fieldName,
          checkName: this.name,
          reason: fieldCheck.reason || `field authorship is ${fieldCheck.authoredOnSite}`,
        });
      }
    }
    return excluded;
  }
}

export class CollectionOrSingletonRule {
  constructor({
    minimumCollectionItems = MINIMUM_COLLECTION_ITEMS,
    minimumSingletonPages = MINIMUM_SINGLETON_PAGES,
  } = {}) {
    this.name = 'collection-or-singleton';
    this.minimumCollectionItems = minimumCollectionItems;
    this.minimumSingletonPages = minimumSingletonPages;
  }

  evaluate(context) {
    const totalItemCount = context.measures?.totalItemCount ?? 0;
    const distinctPageCount = context.measures?.distinctPageCount ?? 0;
    const contentRole = context.effectiveAnswers.contentRole?.value ?? 'unsure';
    const evidenceIds = context.measures?.evidenceIds || [];

    if (totalItemCount >= this.minimumCollectionItems) {
      return {
        passed: true,
        isSingleton: false,
        reason: `Candidate has ${totalItemCount} items (meets collection threshold of ${this.minimumCollectionItems})`,
        evidenceIds,
        flags: [],
      };
    }

    if (totalItemCount === 1 && distinctPageCount >= this.minimumSingletonPages) {
      if (contentRole === 'thing') {
        return {
          passed: true,
          isSingleton: true,
          reason: `Single data item appears across ${distinctPageCount} pages as a singleton`,
          evidenceIds,
          flags: [],
        };
      }
      return {
        passed: false,
        classification: 'fragment',
        hint: 'fragment',
        reason: `Identical non-thing layout appears across ${distinctPageCount} pages and stays a fragment`,
        evidenceIds,
        flags: contentRole === 'unsure'
          ? [{ kind: 'unsure-check', checkName: this.name, detail: 'Repeated single item has unsure content role' }]
          : [],
      };
    }

    return {
      passed: false,
      classification: 'page',
      hint: 'page',
      reason: `Candidate has ${totalItemCount} item(s), below the collection threshold of ${this.minimumCollectionItems}`,
      evidenceIds,
      flags: [],
    };
  }
}

export class ReuseOrThingRule {
  constructor() {
    this.name = 'reuse-or-thing';
  }

  evaluate(context) {
    const shownOutsidePage = Boolean(context.measures?.shownOutsidePage);
    const contentRole = context.effectiveAnswers.contentRole?.value ?? 'unsure';
    const evidenceIds = context.effectiveAnswers.contentRole?.evidenceIds || [];

    if (contentRole === 'thing') {
      return {
        passed: true,
        reason: 'Candidate describes a domain thing',
        evidenceIds,
        flags: [],
      };
    }

    if (shownOutsidePage && contentRole === 'unsure') {
      return {
        passed: true,
        reason: 'Candidate is shown outside its page',
        evidenceIds,
        flags: [],
      };
    }

    if (!shownOutsidePage && contentRole === 'unsure') {
      return {
        passed: false,
        classification: 'page',
        hint: 'block',
        reason: 'Candidate is not shown outside its page and content role is unsure',
        evidenceIds,
        flags: [{ kind: 'unsure-check', checkName: this.name, detail: 'Not shown outside page and role is unsure' }],
      };
    }

    if (shownOutsidePage && (contentRole === 'layout' || contentRole === 'navigation')) {
      return {
        passed: false,
        classification: 'page',
        hint: 'block',
        reason: `Conflict: candidate is shown outside its page but classified as ${contentRole}`,
        evidenceIds,
        flags: [{
          kind: 'conflict',
          checkName: this.name,
          detail: `Shown outside page conflicts with content role "${contentRole}"`,
        }],
      };
    }

    return {
      passed: false,
      classification: 'page',
      hint: 'block',
      reason: `Candidate is ${contentRole} and is not shown outside its page`,
      evidenceIds,
      flags: [],
    };
  }
}

export class PolicyAllowedRule {
  constructor() {
    this.name = 'policy-allowed';
  }

  evaluate(context) {
    const exclusion = context.effectiveAnswers.policyExclusion?.value ?? 'unsure';
    const evidenceIds = context.effectiveAnswers.policyExclusion?.evidenceIds || [];
    const excludedFields = this.collectPolicyExcludedFields(context.fieldChecks || []);

    if (exclusion === 'none') {
      return {
        passed: true,
        reason: 'Allowed by built-in policy and site rules',
        evidenceIds,
        flags: [],
        excludedFields,
      };
    }

    if (exclusion === 'unsure') {
      return {
        passed: false,
        classification: 'excluded',
        hint: 'excluded',
        policyRule: 'unsure',
        reason: 'Policy status is unsure; default keeps candidate out of structured content',
        evidenceIds,
        flags: [{ kind: 'unsure-check', checkName: this.name, detail: 'Policy check answer is unsure' }],
        excludedFields,
      };
    }

    const ruleKind = BUILT_IN_POLICY_RULES.has(exclusion) ? 'built-in policy' : 'site rule';
    return {
      passed: false,
      classification: 'excluded',
      hint: 'excluded',
      policyRule: exclusion,
      reason: `Excluded by ${ruleKind}: ${exclusion}`,
      evidenceIds,
      flags: [],
      excludedFields,
    };
  }

  collectPolicyExcludedFields(fieldChecks) {
    const excluded = [];
    for (const fieldCheck of fieldChecks) {
      if (fieldCheck.policyExclusion && fieldCheck.policyExclusion !== 'none') {
        excluded.push({
          fieldName: fieldCheck.fieldName,
          checkName: this.name,
          reason: fieldCheck.reason || `excluded by policy rule ${fieldCheck.policyExclusion}`,
        });
      }
    }
    return excluded;
  }
}

export const DEFAULT_STRUCTURED_CONTENT_RULES = Object.freeze([
  new SiteAuthorshipRule(),
  new CollectionOrSingletonRule(),
  new ReuseOrThingRule(),
  new PolicyAllowedRule(),
]);
