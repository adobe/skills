import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SelfChecker, UsageAggregator, ViewIntegrationChecker } from '../core/self-checker.mjs';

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
          classification: 'structured-content',
          evaluation: { accepted: true, reworkRounds: 0, rounds: [{ round: 0, accepted: true, rejectedAnswers: [] }] },
          flags: [],
          excludedFields: [],
        },
      ],
    };
    const manifest = {
      schemas: [{ typeName: 'event', valid: true, errors: [] }],
      documents: [{ typeName: 'event', slug: 'spring-workshop', valid: true, errors: [], missingRequiredFields: [], losses: [] }],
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
      decisions: { candidates: [{ candidateId: 'cand-events', classification: 'structured-content', evaluation: { accepted: true, reworkRounds: 0 }, flags: [] }] },
      manifest: { schemas: [{ typeName: 'event', valid: true }], documents: [{ typeName: 'event', slug: 'spring', valid: true }] },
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

describe('ViewIntegrationChecker', () => {
  function fixture() {
    const facts = {
      pages: [
        { slug: 'events', url: 'https://source.example/events' },
        { slug: 'spring-workshop', url: 'https://source.example/events/spring-workshop' },
      ],
      units: [
        { unitId: 'events:item1', pageSlug: 'events', pageUrl: 'https://source.example/events', kind: 'repeated-item' },
        { unitId: 'spring-workshop:detail', pageSlug: 'spring-workshop', pageUrl: 'https://source.example/events/spring-workshop', kind: 'page-detail' },
      ],
      hints: { listingSignals: [{ pageSlug: 'events' }] },
    };
    const manifest = {
      schemas: [{ typeName: 'event', valid: true }],
      documents: [{ typeName: 'event', pluralName: 'events', slug: 'spring-workshop', valid: true }],
    };
    const documentsByKey = new Map([
      ['event/spring-workshop', { document: {}, meta: { unitIds: ['events:item1', 'spring-workshop:detail'] } }],
    ]);
    const views = {
      _provenance: { stage: 'integrate' },
      listings: [{
        sourcePageSlug: 'events',
        sourcePageUrl: 'https://source.example/events',
        outputUrl: 'https://preview.example/events',
        implementationRefs: ['scripts/events.js'],
        items: [{
          typeName: 'event',
          slug: 'spring-workshop',
          documentPath: '/structured-content/events/spring-workshop.html',
          detailUrl: 'https://preview.example/events/spring-workshop',
        }],
        checks: { pageRendered: true, renderedItemCount: 1, linksResolve: true, evidence: ['browser check: listing'] },
      }],
      details: [{
        typeName: 'event',
        slug: 'spring-workshop',
        sourcePageUrl: 'https://source.example/events/spring-workshop',
        outputUrl: 'https://preview.example/events/spring-workshop',
        documentPath: '/structured-content/events/spring-workshop.html',
        implementationRefs: ['scripts/events.js'],
        checks: { pageRendered: true, contentMatches: true, canonicalMatches: true, evidence: ['browser check: detail'] },
      }],
    };
    return { facts, manifest, documentsByKey, views };
  }

  it('accepts complete listing and detail bindings for published documents', () => {
    const result = new ViewIntegrationChecker().check(fixture());

    assert.equal(result.valid, true, result.errors.join('\n'));
    assert.equal(result.expectedListingCount, 1);
    assert.equal(result.expectedDetailCount, 1);
    assert.equal(result.coveredDocumentCount, 1);
  });

  it('rejects missing routes, changed paths and absent evidence', () => {
    const input = fixture();
    input.views.listings = [];
    input.views.details[0].outputUrl = 'https://preview.example/new-path';
    input.views.details[0].checks.evidence = [];

    const result = new ViewIntegrationChecker().check(input);

    assert.equal(result.valid, false);
    assert.match(result.errors.join('\n'), /missing listing integration/);
    assert.match(result.errors.join('\n'), /preserve the source path/);
    assert.match(result.errors.join('\n'), /verification evidence/);
  });

  it('requires source listing items to be present in their bound listing', () => {
    const input = fixture();
    input.views.listings[0].items = [];
    input.views.listings[0].checks.renderedItemCount = 0;

    const result = new ViewIntegrationChecker().check(input);

    assert.equal(result.valid, false);
    assert.match(result.errors.join('\n'), /omits published item event\/spring-workshop/);
  });

  it('matches the publisher-normalized document path and reports the expected path', () => {
    const input = fixture();
    input.manifest.documents[0].pluralName = 'News Items';
    input.views.listings[0].items[0].documentPath = '/structured-content/news-items/spring-workshop.html';
    input.views.details[0].documentPath = '/structured-content/news-items/spring-workshop.html';

    assert.equal(new ViewIntegrationChecker().check(input).valid, true);

    input.views.details[0].documentPath = '/structured-content/News Items/spring-workshop.html';
    const result = new ViewIntegrationChecker().check(input);
    assert.equal(result.valid, false);
    assert.match(result.errors.join('\n'), /must match published DA path \/structured-content\/news-items\/spring-workshop\.html/);
  });
});
