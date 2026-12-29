import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { RuleEngine } from '../core/rule-engine.mjs';
import { ANSWER_VALUES, POLICY_EXCLUSIONS, PROFILE_NAME } from '../profiles/structured/constants.mjs';
import {
  DEFAULT_STRUCTURED_CONTENT_RULES,
  STRUCTURED_CONTENT_FALLBACK_DEFAULTS,
} from '../profiles/structured/rules.mjs';

function buildStructuredContentEngine(rules = DEFAULT_STRUCTURED_CONTENT_RULES) {
  return new RuleEngine({
    rules,
    positiveClassification: PROFILE_NAME,
    fallbackDefaults: STRUCTURED_CONTENT_FALLBACK_DEFAULTS,
  });
}

function buildBaseContext(overrides = {}) {
  return {
    candidateId: 'cand-events',
    measures: {
      totalItemCount: 4,
      distinctPageCount: 2,
      shownOutsidePage: true,
      evidenceIds: ['ev-str-1'],
    },
    answers: {
      authoredOnSite: { value: ANSWER_VALUES.YES, evidenceIds: ['ev-run-1', 'ev-str-1', 'ev-sem-1'] },
      contentRole: { value: 'thing', evidenceIds: ['ev-sem-1', 'ev-dec-1'] },
      schemaAlignment: { value: ANSWER_VALUES.YES, evidenceIds: ['ev-str-1', 'ev-sem-1'] },
      policyExclusion: { value: POLICY_EXCLUSIONS.NONE, evidenceIds: ['ev-sem-1'] },
    },
    evaluation: {
      accepted: true,
      reworkRounds: 0,
      rounds: [{ round: 0, accepted: true, rejectedAnswers: [] }],
      rejectedAnswers: [],
    },
    evidenceById: new Map([
      ['ev-run-1', { id: 'ev-run-1', layer: 'runtime' }],
      ['ev-str-1', { id: 'ev-str-1', layer: 'structural' }],
      ['ev-sem-1', { id: 'ev-sem-1', layer: 'semantic' }],
      ['ev-dec-1', { id: 'ev-dec-1', layer: 'declared' }],
    ]),
    ...overrides,
  };
}

describe('RuleEngine', () => {
  it('classifies a candidate as structured with high confidence, ruleTrace and signalLayers when all rules pass', () => {
    const engine = buildStructuredContentEngine();
    const context = buildBaseContext();

    const decision = engine.evaluateCandidate(context);

    assert.equal(decision.classification, PROFILE_NAME);
    assert.equal(decision.decidingRule, 'all-passed');
    assert.equal(decision.confidence.classification, 'high');
    assert.equal(decision.ruleTrace.length, 5);
    assert.equal(decision.ruleTrace.every((step) => step.passed === true), true);
    assert.deepEqual(decision.signalLayers, ['declared', 'runtime', 'semantic', 'structural']);
    assert.equal(decision.flags.length, 0);
  });

  it('classifies non-authored runtime content as dynamic on the first rule with medium confidence for 2 layers', () => {
    const engine = buildStructuredContentEngine();
    const context = buildBaseContext({
      answers: {
        authoredOnSite: { value: 'no', evidenceIds: ['ev-run-1', 'ev-str-1'] },
        contentRole: { value: 'thing', evidenceIds: ['ev-sem-1'] },
        policyExclusion: { value: POLICY_EXCLUSIONS.NONE, evidenceIds: ['ev-sem-1'] },
      },
    });

    const decision = engine.evaluateCandidate(context);

    assert.equal(decision.classification, 'dynamic');
    assert.equal(decision.decidingRule, 'site-authorship');
    assert.equal(decision.confidence.classification, 'medium');
    assert.equal(decision.ruleTrace.length, 1);
    assert.equal(decision.ruleTrace[0].passed, false);
  });

  it('keeps unsure authorship out of structured content with a flag and low confidence', () => {
    const engine = buildStructuredContentEngine();
    const context = buildBaseContext({
      answers: {
        authoredOnSite: { value: 'unsure', evidenceIds: ['ev-run-1'] },
        contentRole: { value: 'thing', evidenceIds: ['ev-sem-1'] },
        policyExclusion: { value: POLICY_EXCLUSIONS.NONE, evidenceIds: ['ev-sem-1'] },
      },
    });

    const decision = engine.evaluateCandidate(context);

    assert.equal(decision.classification, 'dynamic');
    assert.equal(decision.flags.some((flag) => flag.kind === 'unsure-check'), true);
    assert.equal(decision.confidence.classification, 'low');
  });

  it('classifies a single repeated layout candidate across pages as a fragment', () => {
    const engine = buildStructuredContentEngine();
    const context = buildBaseContext({
      measures: { totalItemCount: 1, distinctPageCount: 3, shownOutsidePage: true },
      answers: {
        authoredOnSite: { value: 'yes', evidenceIds: ['ev-run-1', 'ev-str-1'] },
        contentRole: { value: 'layout', evidenceIds: ['ev-sem-1'] },
        policyExclusion: { value: POLICY_EXCLUSIONS.NONE, evidenceIds: ['ev-sem-1'] },
      },
    });

    const decision = engine.evaluateCandidate(context);

    assert.equal(decision.classification, 'fragment');
    assert.equal(decision.hint, 'fragment');
    assert.equal(decision.decidingRule, 'collection-or-singleton');
  });

  it('accepts a single thing shown across multiple pages as a structured singleton without requiring cross-item schemaAlignment', () => {
    const engine = buildStructuredContentEngine();
    const context = buildBaseContext({
      measures: { totalItemCount: 1, distinctPageCount: 4, shownOutsidePage: true },
      answers: {
        authoredOnSite: { value: ANSWER_VALUES.YES, evidenceIds: ['ev-run-1', 'ev-str-1', 'ev-sem-1'] },
        contentRole: { value: 'thing', evidenceIds: ['ev-sem-1', 'ev-dec-1'] },
        policyExclusion: { value: POLICY_EXCLUSIONS.NONE, evidenceIds: ['ev-sem-1'] },
      },
    });

    const decision = engine.evaluateCandidate(context);

    assert.equal(decision.classification, PROFILE_NAME);
    assert.equal(decision.isSingleton, true);
  });

  it('classifies a one-off candidate with fewer than three items as a page', () => {
    const engine = buildStructuredContentEngine();
    const context = buildBaseContext({
      measures: { totalItemCount: 2, distinctPageCount: 1, shownOutsidePage: false },
    });

    const decision = engine.evaluateCandidate(context);

    assert.equal(decision.classification, 'page');
    assert.equal(decision.hint, 'page');
    assert.equal(decision.decidingRule, 'collection-or-singleton');
  });

  it('flags a conflict when content is shown outside its page but classified as layout', () => {
    const engine = buildStructuredContentEngine();
    const context = buildBaseContext({
      measures: { totalItemCount: 5, distinctPageCount: 3, shownOutsidePage: true },
      answers: {
        authoredOnSite: { value: 'yes', evidenceIds: ['ev-run-1', 'ev-str-1'] },
        contentRole: { value: 'layout', evidenceIds: ['ev-sem-1'] },
        policyExclusion: { value: POLICY_EXCLUSIONS.NONE, evidenceIds: ['ev-sem-1'] },
      },
    });

    const decision = engine.evaluateCandidate(context);

    assert.equal(decision.classification, 'page');
    assert.equal(decision.hint, 'block');
    assert.equal(decision.decidingRule, 'reuse-or-thing');
    assert.equal(decision.flags.some((flag) => flag.kind === 'conflict'), true);
  });

  it('passes reuse-or-thing when shown outside its page even if content role is unsure', () => {
    const engine = buildStructuredContentEngine();
    const context = buildBaseContext({
      measures: { totalItemCount: 4, distinctPageCount: 2, shownOutsidePage: true },
      answers: {
        authoredOnSite: { value: ANSWER_VALUES.YES, evidenceIds: ['ev-run-1', 'ev-str-1', 'ev-sem-1'] },
        contentRole: { value: 'unsure', evidenceIds: ['ev-sem-1'] },
        schemaAlignment: { value: ANSWER_VALUES.YES, evidenceIds: ['ev-str-1'] },
        policyExclusion: { value: POLICY_EXCLUSIONS.NONE, evidenceIds: ['ev-sem-1'] },
      },
    });

    const decision = engine.evaluateCandidate(context);

    assert.equal(decision.classification, PROFILE_NAME);
  });

  it('classifies variable-structure collections as page when schemaAlignment is no', () => {
    const engine = buildStructuredContentEngine();
    const context = buildBaseContext({
      answers: {
        authoredOnSite: { value: ANSWER_VALUES.YES, evidenceIds: ['ev-run-1', 'ev-str-1'] },
        contentRole: { value: 'thing', evidenceIds: ['ev-sem-1'] },
        schemaAlignment: { value: ANSWER_VALUES.NO, evidenceIds: ['ev-str-1', 'ev-sem-1'] },
        policyExclusion: { value: POLICY_EXCLUSIONS.NONE, evidenceIds: ['ev-sem-1'] },
      },
    });

    const decision = engine.evaluateCandidate(context);

    assert.equal(decision.classification, 'page');
    assert.equal(decision.hint, 'page');
    assert.equal(decision.decidingRule, 'schema-alignment');
    assert.equal(decision.flags.length, 0);
  });

  it('conservatively keeps collections as page with an unsure flag when schemaAlignment is unsure or omitted', () => {
    const engine = buildStructuredContentEngine();
    const context = buildBaseContext({
      answers: {
        authoredOnSite: { value: ANSWER_VALUES.YES, evidenceIds: ['ev-run-1', 'ev-str-1'] },
        contentRole: { value: 'thing', evidenceIds: ['ev-sem-1'] },
        policyExclusion: { value: POLICY_EXCLUSIONS.NONE, evidenceIds: ['ev-sem-1'] },
      },
    });

    const decision = engine.evaluateCandidate(context);

    assert.equal(decision.classification, 'page');
    assert.equal(decision.decidingRule, 'schema-alignment');
    assert.equal(decision.confidence.classification, 'low');
    assert.equal(decision.flags.some((flag) => flag.kind === 'unsure-check' && flag.checkName === 'schema-alignment'), true);
  });

  it('excludes candidates matched by the built-in policy such as regulated PII', () => {
    const engine = buildStructuredContentEngine();
    const context = buildBaseContext({
      answers: {
        authoredOnSite: { value: ANSWER_VALUES.YES, evidenceIds: ['ev-run-1', 'ev-str-1'] },
        contentRole: { value: 'thing', evidenceIds: ['ev-sem-1'] },
        schemaAlignment: { value: ANSWER_VALUES.YES, evidenceIds: ['ev-str-1'] },
        policyExclusion: { value: POLICY_EXCLUSIONS.REGULATED_PII, evidenceIds: ['ev-sem-1'] },
      },
    });

    const decision = engine.evaluateCandidate(context);

    assert.equal(decision.classification, 'excluded');
    assert.equal(decision.decidingRule, 'policy-allowed');
    assert.equal(decision.policyRule, 'regulated-pii');
    assert.match(decision.reason, /built-in policy/);
  });

  it('excludes candidates matched by an explicit custom rule and surfaces its reason', () => {
    const engine = buildStructuredContentEngine();
    const context = buildBaseContext({
      answers: {
        authoredOnSite: { value: ANSWER_VALUES.YES, evidenceIds: ['ev-run-1', 'ev-str-1'] },
        contentRole: { value: 'thing', evidenceIds: ['ev-sem-1'] },
        schemaAlignment: { value: ANSWER_VALUES.YES, evidenceIds: ['ev-str-1'] },
        policyExclusion: {
          value: POLICY_EXCLUSIONS.CUSTOM_RULE,
          reason: 'Keep press releases as regular pages',
          evidenceIds: ['ev-sem-1'],
        },
      },
    });

    const decision = engine.evaluateCandidate(context);

    assert.equal(decision.classification, 'excluded');
    assert.equal(decision.decidingRule, 'policy-allowed');
    assert.equal(decision.policyRule, 'custom-rule');
    assert.equal(decision.reason, 'Excluded by custom rule: Keep press releases as regular pages');
  });

  it('applies safe fallback defaults after two rejected evaluator rounds using rounds[] history', () => {
    const engine = buildStructuredContentEngine();
    const context = buildBaseContext({
      evaluation: {
        accepted: false,
        reworkRounds: 2,
        rounds: [
          { round: 0, accepted: false, rejectedAnswers: [{ question: 'authoredOnSite', reason: 'missing check' }] },
          { round: 1, accepted: false, rejectedAnswers: [{ question: 'authoredOnSite', reason: 'still missing' }] },
          { round: 2, accepted: false, rejectedAnswers: [{ question: 'authoredOnSite', reason: 'unresolved' }] },
        ],
      },
    });

    const decision = engine.evaluateCandidate(context);

    assert.equal(decision.classification, 'dynamic');
    assert.equal(decision.confidence.classification, 'low');
    assert.equal(decision.flags.some((flag) => flag.kind === 'rejected-default-applied'), true);
  });

  it('preserves a human override from a prior decision record on subsequent runs', () => {
    const engine = buildStructuredContentEngine();
    const priorDecision = {
      candidateId: 'cand-events',
      classification: 'excluded',
      decidingRule: 'human-override',
      changedBy: { person: 'reviewer', date: '2026-12-07' },
    };
    const context = buildBaseContext({ priorDecision });

    const decision = engine.evaluateCandidate(context);

    assert.equal(decision.classification, 'excluded');
    assert.deepEqual(decision.changedBy, { person: 'reviewer', date: '2026-12-07' });
    assert.equal(decision.preservedHumanDecision, true);
  });

  it('supports adding custom rules via constructor injection (Open/Closed)', () => {
    const customRule = {
      name: 'custom-minimum-pages',
      evaluate(context) {
        if (context.measures.distinctPageCount < 5) {
          return { passed: false, classification: 'page', hint: 'page', reason: 'Requires five pages' };
        }
        return { passed: true, reason: 'Meets page requirement' };
      },
    };
    const engine = buildStructuredContentEngine([...DEFAULT_STRUCTURED_CONTENT_RULES, customRule]);
    const context = buildBaseContext();

    const decision = engine.evaluateCandidate(context);

    assert.equal(decision.classification, 'page');
    assert.equal(decision.decidingRule, 'custom-minimum-pages');
  });

  it('collects field-level dynamic and policy exclusions without rejecting the whole candidate', () => {
    const engine = buildStructuredContentEngine();
    const context = buildBaseContext({
      fieldChecks: [
        { fieldName: 'liveStock', authoredOnSite: 'no', policyExclusion: POLICY_EXCLUSIONS.NONE, reason: 'Inventory API' },
        { fieldName: 'authorPhone', authoredOnSite: 'yes', policyExclusion: POLICY_EXCLUSIONS.REGULATED_PII, reason: 'Private contact detail' },
        { fieldName: 'title', authoredOnSite: 'yes', policyExclusion: POLICY_EXCLUSIONS.NONE },
      ],
    });

    const decision = engine.evaluateCandidate(context);

    assert.equal(decision.classification, PROFILE_NAME);
    assert.equal(decision.excludedFields.length, 2);
    assert.deepEqual(
      decision.excludedFields.map((entry) => entry.fieldName),
      ['liveStock', 'authorPhone'],
    );
  });
});
