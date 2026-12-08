import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ProfileRegistry } from '../core/profile-registry.mjs';
import { DecisionRecorder } from '../core/record-orchestrator.mjs';
import {
  STRUCTURED_CONTENT_PROFILE_NAME,
  createDefaultProfileRegistry,
} from '../profiles/structured-content/index.mjs';

describe('ProfileRegistry and Open/Closed DecisionProfile extension', () => {
  it('registers structured-content by default and rejects unknown profile names', () => {
    const registry = createDefaultProfileRegistry();

    const profile = registry.get(STRUCTURED_CONTENT_PROFILE_NAME);

    assert.equal(profile.name, 'structured-content');
    assert.equal(profile.positiveClassification, 'structured-content');
    assert.throws(() => registry.get('nonexistent'), /Unknown decision profile/);
  });

  it('runs a custom DecisionProfile through DecisionRecorder without modifying core modules', async () => {
    const fragmentProfile = {
      name: 'fragments',
      description: 'Detect reusable cross-page layout fragments.',
      positiveClassification: 'reusable-fragment',
      rules: [
        {
          name: 'multi-page-appearance',
          evaluate(context) {
            if ((context.measures?.distinctPageCount || 0) >= 2) {
              return { passed: true, reason: 'Appears on multiple pages', evidenceIds: ['ev-1'] };
            }
            return { passed: false, classification: 'page-local', hint: 'page', reason: 'Single page only', evidenceIds: ['ev-1'] };
          },
        },
      ],
      fallbackDefaults: {},
      validator: {
        validate: () => ({ valid: true, errors: [] }),
      },
    };
    const registry = new ProfileRegistry().register(fragmentProfile);
    const recorder = new DecisionRecorder({ profile: registry.get('fragments') });

    const recorded = await recorder.recordAll({
      facts: {
        units: [],
        evidence: [{ id: 'ev-1', layer: 'structural', pageSlug: 'home', detail: 'promo band' }],
      },
      measures: {
        candidates: [
          { candidateId: 'cand-promo', distinctPageCount: 3, items: [], slots: [] },
          { candidateId: 'cand-hero', distinctPageCount: 1, items: [], slots: [] },
        ],
      },
      proposal: {
        candidates: [
          { candidateId: 'cand-promo', answers: { reuse: { value: 'yes', evidenceIds: ['ev-1'] } } },
          { candidateId: 'cand-hero', answers: { reuse: { value: 'no', evidenceIds: ['ev-1'] } } },
        ],
      },
      evaluation: { candidates: [] },
    });

    assert.equal(recorded.decisions.profile, 'fragments');
    assert.equal(recorded.decisions.candidates[0].classification, 'reusable-fragment');
    assert.equal(recorded.decisions.candidates[1].classification, 'page-local');
  });
});
