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

  it('matches BodySection image src, alt and file href attributes including origin-normalized paths', () => {
    const facts = {
      pages: [{ slug: 'trips__alpine', url: 'https://example.org/trips/alpine.html', title: 'Alpine Trail' }],
      units: [
        {
          unitId: 'trips__alpine:u1',
          pageSlug: 'trips__alpine',
          pageUrl: 'https://example.org/trips/alpine.html',
          slots: [
            { slotId: 'heading', role: 'heading', value: 'Alpine Trail' },
            {
              slotId: 'body',
              role: 'body',
              value: 'Trail overview.',
              rawHtml: [
                '<p>Trail overview.</p>',
                '<figure><img src="/media/ridge.jpg" alt="Rocky ridge &amp; pass"></figure>',
                '<figure><img src="https://example.org/media/camp.jpg" alt="Base camp"></figure>',
                '<p><a href="/files/route-map.pdf">Download route map</a></p>',
              ].join(''),
            },
          ],
        },
      ],
    };
    const checker = new SelfChecker();

    const report = checker.check({
      facts,
      groups: { candidates: [{ candidateId: 'cand-trips', unitIds: ['trips__alpine:u1'] }] },
      decisions: { candidates: [{ candidateId: 'cand-trips', classification: PROFILE_NAME, evaluation: { accepted: true, reworkRounds: 0 }, flags: [] }] },
      manifest: { schemas: [{ schemaName: 'trip', valid: true }], documents: [{ schemaName: 'trip', documentName: 'alpine', valid: true }] },
      schemasByType: new Map([['trip', { properties: { data: { properties: { title: { type: 'string' }, body: { type: 'array' } } } } }]]),
      documentsByKey: new Map([
        ['trip/alpine', {
          document: {
            metadata: { title: 'Alpine Trail' },
            data: {
              title: 'Alpine Trail',
              body: [
                { text: '<p>Trail overview.</p>' },
                { image: { src: 'https://example.org/media/ridge.jpg', alt: 'Rocky ridge & pass' } },
                { image: { src: '/media/camp.jpg', alt: 'Base camp' } },
                { file: { src: 'https://example.org/files/route-map.pdf' } },
              ],
            },
          },
          meta: { sourcePageSlug: 'trips__alpine', missingRequiredFields: [], losses: [] },
        }],
      ]),
    });

    assert.equal(report.valueParity.mismatches.length, 0);
    assert.equal(report.valueParity.parityRate, 1);
  });

  it('still flags invented media src, cross-origin spoofed src and invented image alt values', () => {
    const facts = {
      pages: [{ slug: 'trips__alpine', url: 'https://example.org/trips/alpine.html', title: 'Alpine Trail' }],
      units: [
        {
          unitId: 'trips__alpine:u1',
          pageSlug: 'trips__alpine',
          pageUrl: 'https://example.org/trips/alpine.html',
          slots: [
            {
              slotId: 'body',
              role: 'body',
              value: 'Trail overview.',
              rawHtml: '<p>Trail overview.</p><figure><img src="/media/ridge.jpg" alt="Rocky ridge"></figure>',
            },
          ],
        },
      ],
    };
    const checker = new SelfChecker();

    const report = checker.check({
      facts,
      groups: { candidates: [{ candidateId: 'cand-trips', unitIds: ['trips__alpine:u1'] }] },
      decisions: { candidates: [{ candidateId: 'cand-trips', classification: PROFILE_NAME, evaluation: { accepted: true, reworkRounds: 0 }, flags: [] }] },
      manifest: { schemas: [{ schemaName: 'trip', valid: true }], documents: [{ schemaName: 'trip', documentName: 'alpine', valid: true }] },
      schemasByType: new Map([['trip', { properties: { data: { properties: { body: { type: 'array' } } } } }]]),
      documentsByKey: new Map([
        ['trip/alpine', {
          document: {
            metadata: { title: 'Alpine Trail' },
            data: {
              body: [
                { image: { src: 'https://other.example.net/media/ridge.jpg', alt: 'Invented caption' } },
                { file: { src: '/files/invented.pdf' } },
              ],
            },
          },
          meta: { sourcePageSlug: 'trips__alpine', missingRequiredFields: [], losses: [] },
        }],
      ]),
    });

    assert.equal(report.valueParity.mismatches.length, 3);
    assert.deepEqual(
      report.valueParity.mismatches.map((item) => item.value),
      ['https://other.example.net/media/ridge.jpg', 'Invented caption', '/files/invented.pdf'],
    );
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
