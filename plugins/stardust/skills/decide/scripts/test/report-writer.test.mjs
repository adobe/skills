import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ReportWriter } from '../core/report-writer.mjs';
import { PROFILE_NAME } from '../profiles/structured/constants.mjs';

describe('ReportWriter', () => {
  it('renders self-check metrics, per-candidate decision report, resolved evidence, slots and evaluator rounds', () => {
    const writer = new ReportWriter();
    const selfChecks = {
      validation: { validSchemas: 1, totalSchemas: 1, validDocuments: 3, totalDocuments: 3, allValid: true },
      valueParity: { matchedValues: 9, totalValues: 9, parityRate: 1, mismatches: [] },
      fillRate: { byType: { event: { title: 1, summary: 0.67 } }, missingRequiredCount: 0 },
      genericNames: { genericCount: 0, totalNames: 3, genericRate: 0, flaggedNames: [] },
      coverage: { coveredUnits: 5, totalUnits: 5, rate: 1 },
      evaluatorAgreement: { firstRoundAccepted: 1, totalCandidates: 1, firstRoundRate: 1 },
      flags: {
        total: 1,
        unsureCount: 1,
        conflictCount: 0,
        rejectedFallbackCount: 0,
        items: [{ candidateId: 'cand-banner', kind: 'unsure-check', detail: 'Authorship unsure' }],
      },
      losses: [{ schemaName: 'event', documentName: 'spring', kind: 'table', summary: 'Schedule table' }],
      excludedFields: [{ candidateId: 'cand-events', fieldName: 'liveStock', reason: 'Inventory API' }],
    };
    const usage = {
      totals: { calls: 2, inputTokens: 1800, outputTokens: 500, costUsd: 0.09, durationMs: 2100 },
      byAnswerer: {
        lead: { calls: 1, inputTokens: 1000, outputTokens: 300, costUsd: 0.06, durationMs: 1200 },
        evaluator: { calls: 1, inputTokens: 800, outputTokens: 200, costUsd: 0.03, durationMs: 900 },
      },
    };
    const facts = {
      evidence: [
        { id: 'ev-str-1', layer: 'structural', pageSlug: 'events', domPath: 'main > ul > li > h3', value: 'Spring Workshop', detail: 'heading slot' },
        { id: 'ev-run-1', layer: 'runtime', pageSlug: 'events', detail: 'in server HTML' },
      ],
    };
    const measures = {
      candidates: [
        {
          candidateId: 'cand-events',
          slots: [
            { slotId: 'heading', role: 'heading', fillRate: 1, varies: true },
            { slotId: 'cta', role: 'link', fillRate: 1, varies: false },
          ],
        },
      ],
    };
    const decisions = {
      candidates: [
        {
          candidateId: 'cand-events',
          classification: PROFILE_NAME,
          decidingRule: 'all-passed',
          reason: 'Passed all eligibility checks',
          confidence: { classification: 'high' },
          signalLayers: ['runtime', 'structural'],
          ruleTrace: [
            { ruleName: 'site-authorship', passed: true, reason: 'Site authors write these values', evidenceIds: ['ev-run-1'] },
          ],
          answers: {
            authoredOnSite: { value: 'yes', evidenceIds: ['ev-run-1'] },
            contentRole: { value: 'thing', evidenceIds: ['ev-str-1'] },
          },
          alternatives: {
            contentRole: [{ choice: 'layout', reasonAgainst: 'Each card describes a dated workshop' }],
          },
          fields: [{ slotId: 'heading', key: 'title', kind: 'string', required: true }],
          excludedFields: [],
          evaluation: {
            accepted: true,
            reworkRounds: 1,
            rounds: [
              { round: 0, accepted: false, rejectedAnswers: [{ question: 'typeNaming', reason: 'Generic name used' }] },
              { round: 1, accepted: true, reworkChanges: 'Renamed to event', rejectedAnswers: [] },
            ],
          },
        },
      ],
    };

    const markdown = writer.render({ selfChecks, usage, decisions, facts, measures });

    assert.match(markdown, /# Decide report/);
    assert.match(markdown, /Validation.*1\/1 schemas, 3\/3 documents/);
    assert.match(markdown, /## Candidate decisions/);
    assert.match(markdown, /### cand-events/);
    assert.match(markdown, /#### Rule check chain/);
    assert.match(markdown, /site-authorship \| Pass/);
    assert.match(markdown, /#### Evidence/);
    assert.match(markdown, /Spring Workshop/);
    assert.match(markdown, /main > ul > li > h3/);
    assert.match(markdown, /#### Rejected alternatives/);
    assert.match(markdown, /Each card describes a dated workshop/);
    assert.match(markdown, /#### Promoted and skipped slots/);
    assert.match(markdown, /Promoted -> title \(string\)/);
    assert.match(markdown, /cta \| link \| 100\.0% \| Skipped \| Static value across items/);
    assert.match(markdown, /#### Evaluator history/);
    assert.match(markdown, /Generic name used/);
    assert.match(markdown, /Renamed to event/);
    assert.match(markdown, /\$0\.0900/);
  });
});
