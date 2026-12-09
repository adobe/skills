import { DECISION_FLAGS } from '../../core/rule-engine.mjs';
import { PROFILE_NAME } from './constants.mjs';

const CLASSIFICATIONS = Object.freeze({
  STRUCTURED: PROFILE_NAME,
  DYNAMIC: 'dynamic',
  FRAGMENT: 'fragment',
  PAGE: 'page',
  EXCLUDED: 'excluded',
});

const HINTS = Object.freeze({
  STRUCTURED: PROFILE_NAME,
  DYNAMIC: 'dynamic',
  FRAGMENT: 'fragment',
  PAGE: 'page',
  BLOCK: 'block',
  EXCLUDED: 'excluded',
});

const ANSWER_VALUES = Object.freeze({
  YES: 'yes',
  NO: 'no',
  NONE: 'none',
  UNSURE: 'unsure',
});

const CONTENT_ROLES = Object.freeze({
  THING: 'thing',
  LAYOUT: 'layout',
  NAVIGATION: 'navigation',
  UNSURE: 'unsure',
});

export const MINIMUM_COLLECTION_ITEMS = 3;
export const SINGLETON_ITEM_COUNT = 1;
export const MINIMUM_SINGLETON_PAGES = 2;
export const BUILT_IN_POLICY_RULES = new Set([
  'personal-profile',
  'user-comments-or-reviews',
  'legal-text',
]);

export const STRUCTURED_CONTENT_FALLBACK_DEFAULTS = Object.freeze({
  authoredOnSite: ANSWER_VALUES.UNSURE,
  contentRole: CONTENT_ROLES.UNSURE,
  policyExclusion: ANSWER_VALUES.UNSURE,
});

export class SiteAuthorshipRule {
  constructor() {
    this.name = 'site-authorship';
  }

  evaluate(context) {
    const answer = context.effectiveAnswers.authoredOnSite?.value ?? ANSWER_VALUES.UNSURE;
    const evidenceIds = context.effectiveAnswers.authoredOnSite?.evidenceIds || [];
    const excludedFields = this.collectDynamicFields(context.fieldChecks || []);
    if (answer === ANSWER_VALUES.YES) {
      return {
        passed: true,
        reason: 'Site authors write these values',
        evidenceIds,
        flags: [],
        excludedFields,
      };
    }
    if (answer === ANSWER_VALUES.NO) {
      return {
        passed: false,
        classification: CLASSIFICATIONS.DYNAMIC,
        hint: HINTS.DYNAMIC,
        reason: 'Another system supplies these values at runtime',
        evidenceIds,
        flags: [],
        excludedFields,
      };
    }
    return {
      passed: false,
      classification: CLASSIFICATIONS.DYNAMIC,
      hint: HINTS.DYNAMIC,
      reason: 'Authorship is unsure. The default keeps the candidate out of structured content.',
      evidenceIds,
      flags: [{ kind: DECISION_FLAGS.UNSURE_CHECK, checkName: this.name, detail: 'Authorship answer is unsure' }],
      excludedFields,
    };
  }

  collectDynamicFields(fieldChecks) {
    const excluded = [];
    for (const fieldCheck of fieldChecks) {
      if (fieldCheck.authoredOnSite === ANSWER_VALUES.NO || fieldCheck.authoredOnSite === ANSWER_VALUES.UNSURE) {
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
    const contentRole = context.effectiveAnswers.contentRole?.value ?? CONTENT_ROLES.UNSURE;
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

    if (totalItemCount === SINGLETON_ITEM_COUNT && distinctPageCount >= this.minimumSingletonPages) {
      if (contentRole === CONTENT_ROLES.THING) {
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
        classification: CLASSIFICATIONS.FRAGMENT,
        hint: HINTS.FRAGMENT,
        reason: `Identical non-thing layout appears across ${distinctPageCount} pages and stays a fragment`,
        evidenceIds,
        flags: contentRole === CONTENT_ROLES.UNSURE
          ? [{ kind: DECISION_FLAGS.UNSURE_CHECK, checkName: this.name, detail: 'Repeated single item has unsure content role' }]
          : [],
      };
    }

    return {
      passed: false,
      classification: CLASSIFICATIONS.PAGE,
      hint: HINTS.PAGE,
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
    const contentRole = context.effectiveAnswers.contentRole?.value ?? CONTENT_ROLES.UNSURE;
    const evidenceIds = context.effectiveAnswers.contentRole?.evidenceIds || [];

    if (contentRole === CONTENT_ROLES.THING) {
      return {
        passed: true,
        reason: 'Candidate describes a domain thing',
        evidenceIds,
        flags: [],
      };
    }

    if (shownOutsidePage && contentRole === CONTENT_ROLES.UNSURE) {
      return {
        passed: true,
        reason: 'Candidate is shown outside its page',
        evidenceIds,
        flags: [],
      };
    }

    if (!shownOutsidePage && contentRole === CONTENT_ROLES.UNSURE) {
      return {
        passed: false,
        classification: CLASSIFICATIONS.PAGE,
        hint: HINTS.BLOCK,
        reason: 'Candidate is not shown outside its page and content role is unsure',
        evidenceIds,
        flags: [{ kind: DECISION_FLAGS.UNSURE_CHECK, checkName: this.name, detail: 'Not shown outside page and role is unsure' }],
      };
    }

    if (shownOutsidePage && (contentRole === CONTENT_ROLES.LAYOUT || contentRole === CONTENT_ROLES.NAVIGATION)) {
      return {
        passed: false,
        classification: CLASSIFICATIONS.PAGE,
        hint: HINTS.BLOCK,
        reason: `Conflict: candidate is shown outside its page but classified as ${contentRole}`,
        evidenceIds,
        flags: [{
          kind: DECISION_FLAGS.CONFLICT,
          checkName: this.name,
          detail: `Shown outside page conflicts with content role "${contentRole}"`,
        }],
      };
    }

    return {
      passed: false,
      classification: CLASSIFICATIONS.PAGE,
      hint: HINTS.BLOCK,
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
    const exclusion = context.effectiveAnswers.policyExclusion?.value ?? ANSWER_VALUES.UNSURE;
    const evidenceIds = context.effectiveAnswers.policyExclusion?.evidenceIds || [];
    const excludedFields = this.collectPolicyExcludedFields(context.fieldChecks || []);

    if (exclusion === ANSWER_VALUES.NONE) {
      return {
        passed: true,
        reason: 'Allowed by built-in policy and site rules',
        evidenceIds,
        flags: [],
        excludedFields,
      };
    }

    if (exclusion === ANSWER_VALUES.UNSURE) {
      return {
        passed: false,
        classification: CLASSIFICATIONS.EXCLUDED,
        hint: HINTS.EXCLUDED,
        policyRule: ANSWER_VALUES.UNSURE,
        reason: 'Policy status is unsure. The default keeps the candidate out of structured content.',
        evidenceIds,
        flags: [{ kind: DECISION_FLAGS.UNSURE_CHECK, checkName: this.name, detail: 'Policy check answer is unsure' }],
        excludedFields,
      };
    }

    const ruleKind = BUILT_IN_POLICY_RULES.has(exclusion) ? 'built-in policy' : 'site rule';
    return {
      passed: false,
      classification: CLASSIFICATIONS.EXCLUDED,
      hint: HINTS.EXCLUDED,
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
      if (fieldCheck.policyExclusion && fieldCheck.policyExclusion !== ANSWER_VALUES.NONE) {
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
