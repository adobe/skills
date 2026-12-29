import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PROFILE_NAME } from '../scripts/profiles/structured/constants.mjs';
import { DecisionScorer } from './scorer.mjs';

describe('DecisionScorer (evals)', () => {
  it('matches expected types by item values rather than names and scores field overlap >= 60%', () => {
    const answerKey = {
      candidates: [
        { candidateId: 'cand-events', expectedClassification: PROFILE_NAME },
        { candidateId: 'cand-hero', expectedClassification: 'page' },
      ],
      types: [
        {
          expectedTypeName: 'workshop',
          fields: [
            { name: 'headline', kind: 'string' },
            { name: 'date', kind: 'date' },
          ],
          items: [
            { values: { headline: 'Spring Workshop', date: '2026-04-10' } },
            { values: { headline: 'Summer Summit', date: '2026-07-15' } },
            { values: { headline: 'Autumn Clinic', date: '2026-10-05' } },
          ],
        },
      ],
    };
    const actualRun = {
      decisions: {
        candidates: [
          { candidateId: 'cand-events', classification: PROFILE_NAME },
          { candidateId: 'cand-hero', classification: 'page' },
        ],
      },
      types: [
        {
          typeName: 'event',
          fields: [
            { key: 'title', kind: 'string' },
            { key: 'event-date', kind: 'date' },
          ],
          documents: [
            {
              documentName: 'spring',
              document: { data: { title: 'Spring Workshop', 'event-date': '2026-04-10' } },
              meta: { unitIds: ['events:u1', 'events__spring:u1'] },
            },
            {
              documentName: 'summer',
              document: { data: { title: 'Summer Summit', 'event-date': '2026-07-15' } },
              meta: { unitIds: ['events:u2', 'events__summer:u1'] },
            },
            {
              documentName: 'autumn',
              document: { data: { title: 'Autumn Clinic', 'event-date': '2026-10-05' } },
              meta: { unitIds: ['events:u3'] },
            },
          ],
        },
      ],
    };
    const scorer = new DecisionScorer();

    const score = scorer.scoreRun({ answerKey, actualRun });

    assert.equal(score.classifications.accuracy, 1);
    assert.equal(score.classifications.structuredContentPrecision, 1);
    assert.equal(score.classifications.structuredContentRecall, 1);
    assert.equal(score.types.matchedCount, 1);
    assert.equal(score.types.matches[0].actualTypeName, 'event');
    assert.equal(score.fields.matchedCount, 2);
    assert.equal(score.fields.kindAccuracy, 1);
    assert.equal(score.items.matchedCount, 3);
    assert.equal(score.reuse.totalAppearances, 5);
    assert.equal(score.reuse.savedEdits, 2);
  });

  it('computes pass^3 stability across three independent runs', () => {
    const runs = [
      { candidates: [{ candidateId: 'cand-a', classification: PROFILE_NAME }, { candidateId: 'cand-b', classification: 'page' }] },
      { candidates: [{ candidateId: 'cand-a', classification: PROFILE_NAME }, { candidateId: 'cand-b', classification: 'fragment' }] },
      { candidates: [{ candidateId: 'cand-a', classification: PROFILE_NAME }, { candidateId: 'cand-b', classification: 'page' }] },
    ];
    const scorer = new DecisionScorer();

    const stability = scorer.computePassAtKStability(runs);

    assert.equal(stability.runCount, 3);
    assert.equal(stability.stableCount, 1);
    assert.equal(stability.totalCandidates, 2);
    assert.equal(stability.rate, 0.5);
    assert.deepEqual(stability.unstableCandidates, ['cand-b']);
  });
});
