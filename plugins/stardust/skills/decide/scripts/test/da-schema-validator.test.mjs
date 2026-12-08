import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DaSchemaValidator } from '../profiles/structured-content/adapters/da-schema-validator.mjs';

function buildValidSchema() {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    type: 'object',
    title: 'Event',
    properties: {
      metadata: {
        title: 'Metadata',
        $ref: 'https://headless.adobe.net/schemas/shared/metadata/versions/1.0.0',
      },
      data: {
        type: 'object',
        title: 'Event Data',
        properties: {
          title: { type: 'string', title: 'Title' },
        },
        required: ['title'],
        additionalProperties: false,
      },
    },
    required: ['metadata', 'data'],
    additionalProperties: false,
  };
}

describe('DaSchemaValidator', () => {
  it('exposes only validation methods and no Helix 5 HTML conversion methods (ISP)', () => {
    const validator = new DaSchemaValidator({ loadSdk: async () => undefined });

    assert.equal(typeof validator.validateSchema, 'function');
    assert.equal(typeof validator.validateData, 'function');
    assert.equal('toHtml' in validator, false);
    assert.equal('fromHtml' in validator, false);
  });

  it('passes options objects to validateSchema and validateData', async () => {
    const calls = [];
    const schema = buildValidSchema();
    const document = {
      metadata: { schemaName: 'event', title: 'Workshop' },
      data: { title: 'Workshop' },
    };
    const fakeSdk = {
      validateSchema: (options) => {
        calls.push(['validateSchema', options]);
        return { valid: true, schemaIssues: [], errors: {} };
      },
      validateData: (options) => {
        calls.push(['validateData', options]);
        return { valid: true, errors: {} };
      },
    };
    const validator = new DaSchemaValidator({ loadSdk: async () => fakeSdk });

    const schemaResult = await validator.validateSchema(schema);
    const dataResult = await validator.validateData(schema, document);

    assert.equal(schemaResult.valid, true);
    assert.deepEqual(schemaResult.errors, []);
    assert.deepEqual(schemaResult.warnings, []);
    assert.equal(schemaResult.source, 'sdk');
    assert.equal(dataResult.valid, true);
    assert.deepEqual(calls[0][1], { schema });
    assert.deepEqual(calls[1][1], { schema, data: document });
  });

  it('surfaces schemaIssues warnings separately without failing valid when no error-severity issues exist', async () => {
    const fakeSdk = {
      validateSchema: () => ({
        valid: true,
        schemaIssues: [
          {
            severity: 'warning',
            reason: 'missing-description',
            message: 'Consider adding a description',
            schemaPath: '#/properties/data/properties/title',
            pointer: '/properties/data/properties/title',
          },
        ],
        errors: {},
      }),
    };
    const validator = new DaSchemaValidator({ loadSdk: async () => fakeSdk });

    const result = await validator.validateSchema(buildValidSchema());

    assert.equal(result.valid, true);
    assert.deepEqual(result.errors, []);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], /missing-description/);
  });

  it('normalizes error-severity schemaIssues and ErrorsByPointer maps into validation errors', async () => {
    const fakeSdk = {
      validateSchema: () => ({
        valid: false,
        schemaIssues: [
          {
            severity: 'error',
            reason: 'unsupported-keyword',
            message: 'oneOf is disallowed',
            schemaPath: '#/properties/data',
            pointer: '/properties/data',
          },
          {
            severity: 'warning',
            reason: 'style-hint',
            message: 'Add a description',
            schemaPath: '#/properties/data',
            pointer: '/properties/data',
          },
        ],
      }),
      validateData: () => ({
        valid: false,
        errors: {
          '/metadata/schemaName': {
            keyword: 'required',
            instancePath: '/metadata',
            message: 'must have required property schemaName',
          },
        },
      }),
    };
    const validator = new DaSchemaValidator({ loadSdk: async () => fakeSdk });

    const schemaResult = await validator.validateSchema(buildValidSchema());
    const dataResult = await validator.validateData(buildValidSchema(), { metadata: {}, data: {} });

    assert.equal(schemaResult.valid, false);
    assert.equal(schemaResult.errors.length, 1);
    assert.match(schemaResult.errors[0], /oneOf is disallowed/);
    assert.equal(schemaResult.warnings.length, 1);
    assert.equal(dataResult.valid, false);
    assert.equal(dataResult.errors.length, 1);
    assert.match(dataResult.errors[0], /\/metadata\/schemaName.*schemaName/);
  });

  it('returns source unavailable with clear install guidance when @adobe/da-sc-sdk is not installed', async () => {
    const validator = new DaSchemaValidator({ loadSdk: async () => undefined });

    const schemaResult = await validator.validateSchema(buildValidSchema());
    const dataResult = await validator.validateData(buildValidSchema(), { metadata: {}, data: {} });

    assert.equal(schemaResult.valid, false);
    assert.equal(schemaResult.source, 'unavailable');
    assert.match(schemaResult.errors[0], /@adobe\/da-sc-sdk/);
    assert.equal(dataResult.valid, false);
    assert.equal(dataResult.source, 'unavailable');
    assert.match(dataResult.errors[0], /@adobe\/da-sc-sdk/);
  });
});
