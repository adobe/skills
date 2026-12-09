import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SelfChecker, UsageAggregator } from '../core/self-checker.mjs';
import { PROFILE_NAME } from '../profiles/structured/constants.mjs';

describe('SelfChecker and UsageAggregator', () => {
  it('computes all seven answer-key-free self-checks on clean artifacts', () => {
    const facts = {
      pages: [{ slug: 'events', url: 'https://example.org/events', title: 'Events' }],
      units: [
        {
          unitId: 'events:u1',
          pageSlug: 'events',
          slots: [{ slotId: 'heading', role: 'heading', value: 'Spring Workshop' }],
        },
        {
          unitId: 'events:u2',
          pageSlug: 'events',
          slots: [{ slotId: 'heading', role: 'heading', value: 'Summer Summit' }],
        },
      ],
    };
    const groups = {
      candidates: [{ candidateId: 'cand-events', unitIds: ['events:u1', 'events:u2'] }],
    };
    const decisions = {
      candidates: [
        {
          candidateId: 'cand-events',
          classification: PROFILE_NAME,
          evaluation: { accepted: true, reworkRounds: 0, rounds: [{ round: 0, accepted: true, rejectedAnswers: [] }] },
          flags: [],
          excludedFields: [],
        },
      ],
    };
    const manifest = {
      schemas: [{ schemaName: 'event', valid: true, errors: [] }],
      documents: [{ schemaName: 'event', documentName: 'spring-workshop', valid: true, errors: [], missingRequiredFields: [], losses: [] }],
    };
    const schemasByType = new Map([
      ['event', { properties: { data: { properties: { title: { type: 'string', title: 'Title' } }, required: ['title'] } } }],
    ]);
    const documentsByKey = new Map([
      ['event/spring-workshop', {
        document: { metadata: { title: 'Spring Workshop' }, data: { title: 'Spring Workshop' } },
        meta: { sourcePageSlug: 'events', missingRequiredFields: [], losses: [] },
      }],
    ]);
    const checker = new SelfChecker();

    const report = checker.check({
      facts,
      groups,
      decisions,
      manifest,
      schemasByType,
      documentsByKey,
    });

    assert.equal(report.validation.allValid, true);
    assert.equal(report.valueParity.parityRate, 1);
    assert.equal(report.genericNames.genericCount, 0);
    assert.equal(report.coverage.rate, 1);
    assert.equal(report.evaluatorAgreement.firstRoundRate, 1);
    assert.equal(report.flags.total, 0);
  });

  it('flags hallucinated document values absent from the captured source page', () => {
    const facts = {
      pages: [{ slug: 'events', url: 'https://example.org/events', title: 'Events' }],
      units: [
        {
          unitId: 'events:u1',
          pageSlug: 'events',
          slots: [{ slotId: 'heading', role: 'heading', value: 'Spring Workshop' }],
        },
      ],
    };
    const checker = new SelfChecker();

    const report = checker.check({
      facts,
      groups: { candidates: [{ candidateId: 'cand-events', unitIds: ['events:u1'] }] },
      decisions: { candidates: [{ candidateId: 'cand-events', classification: PROFILE_NAME, evaluation: { accepted: true, reworkRounds: 0 }, flags: [] }] },
      manifest: { schemas: [{ schemaName: 'event', valid: true }], documents: [{ schemaName: 'event', documentName: 'spring', valid: true }] },
      schemasByType: new Map([['event', { properties: { data: { properties: { title: { type: 'string' } } } } }]]),
      documentsByKey: new Map([
        ['event/spring', {
          document: { metadata: { title: 'Invented Title' }, data: { title: 'Invented Title' } },
          meta: { sourcePageSlug: 'events', missingRequiredFields: [], losses: [] },
        }],
      ]),
    });

    assert.equal(report.valueParity.mismatches.length, 1);
    assert.equal(report.valueParity.mismatches[0].value, 'Invented Title');
    assert.equal(report.valueParity.parityRate, 0);
  });

  it('aggregates AI cost and duration per answerer from usage entries', () => {
    const entries = [
      { answerer: 'lead', inputTokens: 1000, outputTokens: 300, costUsd: 0.05, durationMs: 1200 },
      { answerer: 'lead', inputTokens: 1200, outputTokens: 400, costUsd: 0.06, durationMs: 1500 },
      { answerer: 'evaluator', inputTokens: 800, outputTokens: 200, costUsd: 0.03, durationMs: 900 },
    ];
    const aggregator = new UsageAggregator();

    const summary = aggregator.summarize(entries);

    assert.equal(summary.totals.calls, 3);
    assert.equal(summary.totals.costUsd, 0.14);
    assert.equal(summary.totals.durationMs, 3600);
    assert.equal(summary.byAnswerer.lead.calls, 2);
    assert.equal(summary.byAnswerer.evaluator.costUsd, 0.03);
  });
});
