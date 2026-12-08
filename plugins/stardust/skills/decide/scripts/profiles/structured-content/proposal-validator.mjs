import {
  BOOLEAN_PATTERN,
  INTEGER_PATTERN,
  ISO_DATETIME_PATTERN,
  NUMBER_PATTERN,
  SDK_KEY_PATTERN,
  TIME_PATTERN,
  URL_PATTERN,
  buildPageCorpus,
  isGenericName,
  normalizeIsoDate,
} from '../../core/value-patterns.mjs';

export { SDK_KEY_PATTERN, isGenericName, normalizeIsoDate };

export const ALLOWED_FIELD_KINDS = new Set([
  'string', 'long-text', 'rich-text', 'body-sections',
  'date', 'date-time', 'time',
  'number', 'integer', 'boolean', 'enum',
  'image', 'file', 'url', 'video-link',
  'relation-name', 'string-list', 'object-list',
]);

const MINIMUM_PARITY_VALUE_LENGTH = 4;

function buildError(code, candidateId, message, fixHint, fieldKey) {
  const entry = { code, candidateId, message, fixHint };
  if (fieldKey !== undefined) {
    entry.fieldKey = fieldKey;
  }
  return entry;
}

export class EvidenceReferenceRule {
  validate({ candidate, evidenceById, pageTextBySlug }) {
    const errors = [];
    const answers = candidate.answers || {};
    for (const [answerName, answer] of Object.entries(answers)) {
      if (!answer || !Array.isArray(answer.evidenceIds) || answer.evidenceIds.length === 0) {
        errors.push(buildError(
          'missing-evidence',
          candidate.candidateId,
          `Answer "${answerName}" must cite at least one evidence ID`,
          'Cite one or more IDs from facts.json evidence[]',
        ));
        continue;
      }
      for (const evidenceId of answer.evidenceIds) {
        const record = evidenceById.get(evidenceId);
        if (record === undefined) {
          errors.push(buildError(
            'unknown-evidence',
            candidate.candidateId,
            `Answer "${answerName}" cites unknown evidence ID "${evidenceId}"`,
            'Use only evidence IDs emitted in stardust/decide/facts.json',
          ));
          continue;
        }
        if (record.value && record.pageSlug && pageTextBySlug.has(record.pageSlug)) {
          const pageCorpus = pageTextBySlug.get(record.pageSlug);
          const needle = String(record.value).trim().toLowerCase();
          if (needle.length >= MINIMUM_PARITY_VALUE_LENGTH && !pageCorpus.includes(needle)) {
            errors.push(buildError(
              'evidence-value-not-on-page',
              candidate.candidateId,
              `Evidence "${evidenceId}" value "${record.value}" does not appear on page "${record.pageSlug}"`,
              'Cite only values observed on the referenced captured page',
            ));
          }
        }
      }
    }
    return errors;
  }
}

export class AlternativesRule {
  validate({ candidate }) {
    const errors = [];
    for (const [answerName, answer] of Object.entries(candidate.answers || {})) {
      if (!answer) {
        continue;
      }
      const alternatives = answer.alternatives;
      if (!Array.isArray(alternatives) || alternatives.length === 0) {
        errors.push(buildError(
          'missing-alternatives',
          candidate.candidateId,
          `Answer "${answerName}" must record at least one rejected alternative`,
          'Add alternatives: [{ choice, reasonAgainst }]',
        ));
        continue;
      }
      for (const alternative of alternatives) {
        if (!alternative?.choice || !alternative?.reasonAgainst) {
          errors.push(buildError(
            'incomplete-alternative',
            candidate.candidateId,
            `Alternative in "${answerName}" must include both choice and reasonAgainst`,
            'Provide choice and a concrete reasonAgainst for every alternative',
          ));
        }
      }
    }
    return errors;
  }
}

export class NamingConventionRule {
  validate({ candidate, seenTypeNames }) {
    const errors = [];
    const naming = candidate.answers?.typeNaming;
    if (naming) {
      const singular = String(naming.singular || '').trim();
      if (isGenericName(singular)) {
        errors.push(buildError(
          'generic-name',
          candidate.candidateId,
          `Type name "${singular}" is generic and not allowed`,
          'Use a singular domain term from the site vocabulary',
        ));
      } else if (!SDK_KEY_PATTERN.test(singular)) {
        errors.push(buildError(
          'invalid-key',
          candidate.candidateId,
          `Type name "${singular}" must start with a letter and contain only letters, digits and hyphens`,
          'Rename type to match /^[A-Za-z][A-Za-z0-9-]*$/',
        ));
      } else {
        const lower = singular.toLowerCase();
        if (seenTypeNames.has(lower)) {
          errors.push(buildError(
            'duplicate-type-name',
            candidate.candidateId,
            `Type name "${singular}" duplicates another candidate`,
            'Merge duplicate candidates or pick a distinct domain name',
          ));
        }
        seenTypeNames.add(lower);
      }

      if (!naming.title || String(naming.title).trim() === '') {
        errors.push(buildError(
          'missing-title',
          candidate.candidateId,
          'Type naming must include a non-empty human-readable title',
          'Add title in Title Case for the type',
        ));
      }
    }

    const seenFieldKeys = new Set();
    for (const field of candidate.fields || []) {
      const key = String(field.key || '').trim();
      if (!SDK_KEY_PATTERN.test(key)) {
        errors.push(buildError(
          'invalid-key',
          candidate.candidateId,
          `Field key "${key}" must start with a letter and contain only letters, digits and hyphens`,
          'Rename field key to match /^[A-Za-z][A-Za-z0-9-]*$/',
          key,
        ));
      }
      if (isGenericName(key)) {
        errors.push(buildError(
          'generic-name',
          candidate.candidateId,
          `Field key "${key}" is generic and not allowed`,
          'Use a domain-specific field name from the site vocabulary',
          key,
        ));
      }
      if (seenFieldKeys.has(key.toLowerCase())) {
        errors.push(buildError(
          'duplicate-field-key',
          candidate.candidateId,
          `Field key "${key}" appears more than once on candidate "${candidate.candidateId}"`,
          'Give every field in a schema a unique key',
          key,
        ));
      }
      seenFieldKeys.add(key.toLowerCase());

      if (!field.title || String(field.title).trim() === '') {
        errors.push(buildError(
          'missing-title',
          candidate.candidateId,
          `Field "${key}" must have a non-empty title`,
          'Add a human-readable title on every schema node',
          key,
        ));
      }
    }

    return errors;
  }
}

export class FieldRuleValidator {
  validate({ candidate, candidateMeasures }) {
    const errors = [];
    const slotById = new Map((candidateMeasures?.slots || []).map((slot) => [slot.slotId, slot]));

    for (const field of candidate.fields || []) {
      const key = field.key;
      if (!ALLOWED_FIELD_KINDS.has(field.kind)) {
        errors.push(buildError(
          'unsupported-kind',
          candidate.candidateId,
          `Field "${key}" has unsupported kind "${field.kind}"`,
          `Use one of: ${[...ALLOWED_FIELD_KINDS].join(', ')}`,
          key,
        ));
        continue;
      }

      const slotMetrics = field.slotId ? slotById.get(field.slotId) : undefined;
      if (field.required === true && slotMetrics !== undefined && slotMetrics.fillRate < 1) {
        errors.push(buildError(
          'required-with-gaps',
          candidate.candidateId,
          `Field "${key}" is marked required, but measured fillRate is ${slotMetrics.fillRate}`,
          'Set required: false because not all captured items carry this value',
          key,
        ));
      }

      if (field.kind === 'enum') {
        if (!Array.isArray(field.enumValues) || field.enumValues.length === 0) {
          errors.push(buildError(
            'empty-enum',
            candidate.candidateId,
            `Enum field "${key}" must provide non-empty enumValues`,
            'List the closed allowed values or switch kind to string',
            key,
          ));
        } else if (!field.enumEvidence || !field.enumEvidence.source) {
          errors.push(buildError(
            'unproven-enum',
            candidate.candidateId,
            `Enum field "${key}" lacks closed-list proof from a page or filter`,
            'Provide enumEvidence naming the filter or page listing all values, or change kind to string',
            key,
          ));
        }
      }

      if (field.kind === 'string-list' && Array.isArray(field.enumValues) && field.enumValues.length > 0) {
        if (!field.enumEvidence || !field.enumEvidence.source) {
          errors.push(buildError(
            'unproven-enum',
            candidate.candidateId,
            `String-list field "${key}" specifies enumValues without closed-list proof`,
            'Provide enumEvidence naming the filter or page listing all values, or omit enumValues',
            key,
          ));
        }
      }

      if (slotMetrics !== undefined && Array.isArray(slotMetrics.samples) && slotMetrics.samples.length > 0) {
        const mismatch = this.findSampleMismatch(field, slotMetrics.samples);
        if (mismatch !== undefined) {
          errors.push(buildError(
            'kind-value-mismatch',
            candidate.candidateId,
            `Field "${key}" kind "${field.kind}" does not fit sample value "${mismatch}"`,
            'Change field kind to match all captured sample values',
            key,
          ));
        }
      }
    }

    return errors;
  }

  findSampleMismatch(field, samples) {
    for (const sample of samples) {
      if (field.kind === 'string-list') {
        const entries = Array.isArray(sample)
          ? sample.map((item) => String(item ?? '').trim()).filter(Boolean)
          : String(sample ?? '').split(/[,|\n]/).map((item) => item.trim()).filter(Boolean);
        if (Array.isArray(field.enumValues) && field.enumValues.length > 0) {
          const invalidEntry = entries.find((entry) => !field.enumValues.includes(entry));
          if (invalidEntry !== undefined) {
            return invalidEntry;
          }
        }
        continue;
      }
      const text = String(sample ?? '').trim();
      if (text === '') {
        continue;
      }
      if (field.kind === 'date' && normalizeIsoDate(text) === undefined) {
        return text;
      }
      if (field.kind === 'date-time' && !ISO_DATETIME_PATTERN.test(text)) {
        return text;
      }
      if (field.kind === 'time' && !TIME_PATTERN.test(text)) {
        return text;
      }
      if (field.kind === 'integer' && !INTEGER_PATTERN.test(text)) {
        return text;
      }
      if (field.kind === 'number' && !NUMBER_PATTERN.test(text)) {
        return text;
      }
      if (field.kind === 'boolean' && !BOOLEAN_PATTERN.test(text)) {
        return text;
      }
      if ((field.kind === 'url' || field.kind === 'video-link') && !URL_PATTERN.test(text)) {
        return text;
      }
      if (field.kind === 'enum' && Array.isArray(field.enumValues) && !field.enumValues.includes(text)) {
        return text;
      }
    }
    return undefined;
  }
}

export const DEFAULT_PROPOSAL_VALIDATION_RULES = Object.freeze([
  new EvidenceReferenceRule(),
  new AlternativesRule(),
  new NamingConventionRule(),
  new FieldRuleValidator(),
]);

export class ProposalValidator {
  constructor({ rules = DEFAULT_PROPOSAL_VALIDATION_RULES } = {}) {
    this.rules = [...rules];
  }

  validate({ facts, measures, proposal }) {
    if (!proposal || !Array.isArray(proposal.candidates)) {
      return {
        valid: false,
        errors: [buildError('invalid-proposal', '*', 'proposal.candidates must be an array', 'Provide candidates[]')],
      };
    }

    const evidenceById = new Map((facts?.evidence || []).map((entry) => [entry.id, entry]));
    const measuresById = new Map((measures?.candidates || []).map((entry) => [entry.candidateId, entry]));
    const pageTextBySlug = buildPageCorpus(facts);
    const seenTypeNames = new Set();
    const errors = [];

    for (const candidate of proposal.candidates) {
      const candidateMeasures = measuresById.get(candidate.candidateId);
      if (candidateMeasures === undefined) {
        errors.push(buildError(
          'unknown-candidate',
          candidate.candidateId || 'unknown',
          `Candidate "${candidate.candidateId}" is absent from measures.json`,
          'Propose answers only for candidates present in stardust/decide/measures.json',
        ));
        continue;
      }

      for (const rule of this.rules) {
        const ruleErrors = rule.validate({
          candidate,
          candidateMeasures,
          evidenceById,
          pageTextBySlug,
          seenTypeNames,
        });
        errors.push(...ruleErrors);
      }
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }
}

export function validateProposal(input) {
  return new ProposalValidator().validate(input);
}
