import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ANSWER_VALUES, POLICY_EXCLUSIONS } from '../profiles/structured/constants.mjs';
import { PROPOSAL_ERROR_CODES, ProposalValidator } from '../profiles/structured/proposal-validator.mjs';

function buildValidFixtures() {
  const facts = {
    pages: [{ slug: 'events', url: 'https://example.org/events' }],
    units: [
      {
        unitId: 'events:u1',
        pageSlug: 'events',
        slots: [
          { slotId: 'heading', role: 'heading', value: 'Spring Workshop', evidenceId: 'ev-1' },
          { slotId: 'date', role: 'date', value: '2026-04-10', evidenceId: 'ev-2' },
        ],
      },
    ],
    evidence: [
      { id: 'ev-1', layer: 'structural', pageSlug: 'events', value: 'Spring Workshop' },
      { id: 'ev-2', layer: 'structural', pageSlug: 'events', value: '2026-04-10' },
      { id: 'ev-3', layer: 'semantic', pageSlug: 'events', value: 'Events' },
      { id: 'ev-4', layer: 'runtime', pageSlug: 'events', detail: 'in server HTML' },
    ],
  };

  const measures = {
    candidates: [
      {
        candidateId: 'cand-events',
        totalItemCount: 3,
        distinctPageCount: 2,
        shownOutsidePage: true,
        slots: [
          { slotId: 'heading', role: 'heading', fillRate: 1, varies: true, samples: ['Spring Workshop', 'Summer Summit', 'Autumn Clinic'] },
          { slotId: 'date', role: 'date', fillRate: 1, varies: true, samples: ['2026-04-10', '2026-07-15', '2026-10-05'] },
          { slotId: 'link', role: 'link', fillRate: 1, varies: false, samples: ['Read more'] },
          { slotId: 'summary', role: 'text', fillRate: 0.67, varies: true, samples: ['Hands-on session', 'Annual summit'] },
        ],
      },
    ],
  };

  const proposal = {
    candidates: [
      {
        candidateId: 'cand-events',
        answers: {
          authoredOnSite: {
            value: 'yes',
            evidenceIds: ['ev-4'],
            alternatives: [{ choice: 'no', reasonAgainst: 'Text is present in server HTML' }],
          },
          contentRole: {
            value: 'thing',
            evidenceIds: ['ev-1', 'ev-3'],
            alternatives: [{ choice: 'layout', reasonAgainst: 'Each card describes a dated workshop' }],
          },
          schemaAlignment: {
            value: ANSWER_VALUES.YES,
            evidenceIds: ['ev-1', 'ev-2'],
            alternatives: [{ choice: ANSWER_VALUES.NO, reasonAgainst: 'All workshops share title and date slots' }],
          },
          policyExclusion: {
            value: POLICY_EXCLUSIONS.NONE,
            evidenceIds: ['ev-3'],
            alternatives: [{ choice: POLICY_EXCLUSIONS.REGULATED_PII, reasonAgainst: 'Describes public workshops without private personal data' }],
          },
          typeNaming: {
            singular: 'event',
            plural: 'events',
            title: 'Event',
            schemaOrgType: 'Event',
            evidenceIds: ['ev-3'],
            alternatives: [{ choice: 'workshop', reasonAgainst: 'Navigation calls the whole section Events' }],
          },
        },
        fields: [
          {
            slotId: 'heading',
            key: 'title',
            title: 'Title',
            kind: 'string',
            required: true,
            evidenceIds: ['ev-1'],
            alternatives: [{ choice: 'long-text', reasonAgainst: 'Short single-line heading' }],
          },
          {
            slotId: 'date',
            key: 'event-date',
            title: 'Event Date',
            kind: 'date',
            required: true,
            evidenceIds: ['ev-2'],
            alternatives: [{ choice: 'string', reasonAgainst: 'All values are ISO dates' }],
          },
          {
            slotId: 'summary',
            key: 'summary',
            title: 'Summary',
            kind: 'string',
            required: false,
            evidenceIds: ['ev-1'],
            alternatives: [{ choice: 'rich-text', reasonAgainst: 'Plain short sentences only' }],
          },
        ],
      },
    ],
  };

  return { facts, measures, proposal };
}

describe('ProposalValidator', () => {
  it('accepts a valid proposal with grounded evidence, alternatives, domain names and matching kinds', () => {
    const { facts, measures, proposal } = buildValidFixtures();
    const validator = new ProposalValidator();

    const result = validator.validate({ facts, measures, proposal });

    assert.equal(result.valid, true);
    assert.deepEqual(result.errors, []);
  });

  it('rejects generic type names and invalid field keys', () => {
    const { facts, measures, proposal } = buildValidFixtures();
    proposal.candidates[0].answers.typeNaming.singular = 'card';
    proposal.candidates[0].fields[0].key = '123_bad';
    const validator = new ProposalValidator();

    const result = validator.validate({ facts, measures, proposal });

    assert.equal(result.valid, false);
    assert.equal(result.errors.some((error) => error.code === PROPOSAL_ERROR_CODES.GENERIC_NAME), true);
    assert.equal(result.errors.some((error) => error.code === PROPOSAL_ERROR_CODES.INVALID_KEY), true);
  });

  it('rejects duplicate type names across candidates', () => {
    const { facts, measures, proposal } = buildValidFixtures();
    const second = structuredClone(proposal.candidates[0]);
    second.candidateId = 'cand-events-2';
    proposal.candidates.push(second);
    measures.candidates.push({ ...measures.candidates[0], candidateId: 'cand-events-2' });
    const validator = new ProposalValidator();

    const result = validator.validate({ facts, measures, proposal });

    assert.equal(result.valid, false);
    assert.equal(result.errors.some((error) => error.code === PROPOSAL_ERROR_CODES.DUPLICATE_TYPE_NAME), true);
  });

  it('rejects required fields whose measured fill rate is below 1.0', () => {
    const { facts, measures, proposal } = buildValidFixtures();
    proposal.candidates[0].fields[2].required = true;
    const validator = new ProposalValidator();

    const result = validator.validate({ facts, measures, proposal });

    assert.equal(result.valid, false);
    assert.equal(result.errors.some((error) => error.code === PROPOSAL_ERROR_CODES.REQUIRED_WITH_GAPS), true);
  });

  it('rejects enum fields that lack closed-list evidence from a page or filter', () => {
    const { facts, measures, proposal } = buildValidFixtures();
    proposal.candidates[0].fields[0].kind = 'enum';
    proposal.candidates[0].fields[0].enumValues = ['Spring Workshop', 'Summer Summit', 'Autumn Clinic'];
    const validator = new ProposalValidator();

    const result = validator.validate({ facts, measures, proposal });

    assert.equal(result.valid, false);
    assert.equal(result.errors.some((error) => error.code === PROPOSAL_ERROR_CODES.UNPROVEN_ENUM), true);
  });

  it('rejects field kinds that do not fit the captured sample values', () => {
    const { facts, measures, proposal } = buildValidFixtures();
    proposal.candidates[0].fields[0].kind = 'integer';
    const validator = new ProposalValidator();

    const result = validator.validate({ facts, measures, proposal });

    assert.equal(result.valid, false);
    assert.equal(result.errors.some((error) => error.code === PROPOSAL_ERROR_CODES.KIND_VALUE_MISMATCH), true);
  });

  it('rejects answers missing alternatives or citing unknown evidence IDs', () => {
    const { facts, measures, proposal } = buildValidFixtures();
    proposal.candidates[0].answers.contentRole.alternatives = [];
    proposal.candidates[0].answers.authoredOnSite.evidenceIds = ['ev-missing'];
    const validator = new ProposalValidator();

    const result = validator.validate({ facts, measures, proposal });

    assert.equal(result.valid, false);
    assert.equal(result.errors.some((error) => error.code === PROPOSAL_ERROR_CODES.MISSING_ALTERNATIVES), true);
    assert.equal(result.errors.some((error) => error.code === PROPOSAL_ERROR_CODES.UNKNOWN_EVIDENCE), true);
  });

  it('accepts string-list fields and enforces enumEvidence when enumValues are attached', () => {
    const { facts, measures, proposal } = buildValidFixtures();
    measures.candidates[0].slots.push({
      slotId: 'tags',
      role: 'tag-list',
      fillRate: 1,
      varies: true,
      samples: [['Design', 'Systems'], ['Architecture']],
    });
    proposal.candidates[0].fields.push({
      slotId: 'tags',
      key: 'topics',
      title: 'Topics',
      kind: 'string-list',
      required: false,
      enumValues: ['Design', 'Systems', 'Architecture'],
      evidenceIds: ['ev-1'],
      alternatives: [{ choice: 'string', reasonAgainst: 'Multi-valued topic list' }],
    });
    const validator = new ProposalValidator();

    const withoutProof = validator.validate({ facts, measures, proposal });
    proposal.candidates[0].fields[3].enumEvidence = { source: 'filter-dropdown', evidenceId: 'ev-3' };
    const withProof = validator.validate({ facts, measures, proposal });

    assert.equal(withoutProof.valid, false);
    assert.equal(withoutProof.errors.some((error) => error.code === PROPOSAL_ERROR_CODES.UNPROVEN_ENUM), true);
    assert.equal(withProof.valid, true);
  });

  it('accepts unambiguous calendar date strings for date fields and rejects invalid dates', () => {
    const { facts, measures, proposal } = buildValidFixtures();
    measures.candidates[0].slots[1].samples = ['2026-04-10', 'March 14, 2027', '14 March 2027'];
    const validator = new ProposalValidator();

    const validResult = validator.validate({ facts, measures, proposal });
    measures.candidates[0].slots[1].samples = ['February 30, 2027'];
    const invalidResult = validator.validate({ facts, measures, proposal });

    assert.equal(validResult.valid, true);
    assert.equal(invalidResult.valid, false);
    assert.equal(invalidResult.errors.some((error) => error.code === PROPOSAL_ERROR_CODES.KIND_VALUE_MISMATCH), true);
  });

  it('rejects unknown policyExclusion values on candidate answers and fieldChecks', () => {
    const { facts, measures, proposal } = buildValidFixtures();
    proposal.candidates[0].answers.policyExclusion.value = 'unknown-policy';
    proposal.candidates[0].fieldChecks = [
      { fieldName: 'title', authoredOnSite: 'yes', policyExclusion: 'bogus-field-policy' },
    ];
    const validator = new ProposalValidator();

    const result = validator.validate({ facts, measures, proposal });

    assert.equal(result.valid, false);
    assert.equal(result.errors.filter((error) => error.code === PROPOSAL_ERROR_CODES.INVALID_POLICY_EXCLUSION).length, 2);
  });

  it('rejects custom-rule policyExclusion when reason is missing', () => {
    const { facts, measures, proposal } = buildValidFixtures();
    proposal.candidates[0].answers.policyExclusion.value = 'custom-rule';
    const validator = new ProposalValidator();

    const result = validator.validate({ facts, measures, proposal });

    assert.equal(result.valid, false);
    assert.equal(result.errors.some((error) => error.code === PROPOSAL_ERROR_CODES.MISSING_POLICY_REASON), true);
  });

  it('accepts custom-rule policyExclusion when a non-empty reason is provided', () => {
    const { facts, measures, proposal } = buildValidFixtures();
    proposal.candidates[0].answers.policyExclusion.value = 'custom-rule';
    proposal.candidates[0].answers.policyExclusion.reason = 'Keep press releases as regular pages';
    const validator = new ProposalValidator();

    const result = validator.validate({ facts, measures, proposal });

    assert.equal(result.valid, true);
  });

  it('rejects unknown schemaAlignment values', () => {
    const { facts, measures, proposal } = buildValidFixtures();
    proposal.candidates[0].answers.schemaAlignment.value = 'mostly';
    const validator = new ProposalValidator();

    const result = validator.validate({ facts, measures, proposal });

    assert.equal(result.valid, false);
    assert.equal(result.errors.some((error) => error.code === PROPOSAL_ERROR_CODES.INVALID_SCHEMA_ALIGNMENT), true);
  });
});
