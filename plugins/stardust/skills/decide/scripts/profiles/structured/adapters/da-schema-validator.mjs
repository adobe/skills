import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const SDK_INSTALL_GUIDANCE = '@adobe/da-sc-sdk is not installed in this project. Run `npm i -D @adobe/da-sc-sdk`.';

export async function loadDaScSdk(projectRoot = process.cwd()) {
  try {
    const projectRequire = createRequire(join(projectRoot, 'package.json'));
    const resolved = projectRequire.resolve('@adobe/da-sc-sdk');
    return await import(pathToFileURL(resolved).href);
  } catch {
    try {
      return await import('@adobe/da-sc-sdk');
    } catch {
      return undefined;
    }
  }
}

export function formatSdkError(errorValue) {
  if (typeof errorValue === 'string') {
    return errorValue;
  }
  if (errorValue instanceof Error) {
    return errorValue.message;
  }
  if (errorValue && typeof errorValue === 'object') {
    if (typeof errorValue.message === 'string') {
      return errorValue.message;
    }
    return JSON.stringify(errorValue);
  }
  return String(errorValue);
}

class SdkDiagnosticNormalizer {
  formatSchemaIssue(issue) {
    if (typeof issue === 'string') {
      return issue;
    }
    const location = issue.pointer || issue.schemaPath || '';
    const reason = issue.reason ? `[${issue.reason}] ` : '';
    const message = issue.message || JSON.stringify(issue);
    return location ? `${location}: ${reason}${message}` : `${reason}${message}`;
  }

  extractPointerErrors(rawErrors) {
    if (!rawErrors) {
      return [];
    }
    if (Array.isArray(rawErrors)) {
      return rawErrors.map((entry) => formatSdkError(entry));
    }
    if (typeof rawErrors === 'object') {
      const normalized = [];
      for (const [pointer, detail] of Object.entries(rawErrors)) {
        if (Array.isArray(detail)) {
          for (const item of detail) {
            normalized.push(`${pointer}: ${formatSdkError(item)}`);
          }
        } else if (detail && typeof detail === 'object') {
          const keyword = detail.keyword ? `[${detail.keyword}] ` : '';
          const message = detail.message || JSON.stringify(detail);
          normalized.push(`${pointer}: ${keyword}${message}`);
        } else if (detail !== undefined) {
          normalized.push(`${pointer}: ${String(detail)}`);
        }
      }
      return normalized;
    }
    return [String(rawErrors)];
  }

  normalizeValidationResult(rawResult) {
    if (rawResult === true) {
      return { valid: true, errors: [], warnings: [] };
    }
    if (!rawResult || typeof rawResult !== 'object') {
      return {
        valid: false,
        errors: ['SDK returned an unrecognized validation response'],
        warnings: [],
      };
    }

    const errors = [];
    const warnings = [];

    if (Array.isArray(rawResult.schemaIssues)) {
      for (const issue of rawResult.schemaIssues) {
        const formatted = this.formatSchemaIssue(issue);
        if (issue?.severity === 'error') {
          errors.push(formatted);
        } else {
          warnings.push(formatted);
        }
      }
    }

    errors.push(...this.extractPointerErrors(rawResult.errors));

    const hasExplicitValid = typeof rawResult.valid === 'boolean';
    const hasDiagnostics = errors.length > 0 || warnings.length > 0;
    if (hasExplicitValid && !rawResult.valid && !hasDiagnostics) {
      errors.push('SDK validation failed without diagnostic details');
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
    };
  }
}

export class DaSchemaValidator {
  constructor({
    projectRoot = process.cwd(),
    loadSdk,
    diagnosticNormalizer = new SdkDiagnosticNormalizer(),
  } = {}) {
    this.projectRoot = projectRoot;
    this.sdkLoader = loadSdk || (() => loadDaScSdk(projectRoot));
    this.diagnosticNormalizer = diagnosticNormalizer;
    this.cachedSdk = undefined;
    this.loadAttempted = false;
  }

  async resolveSdk() {
    if (!this.loadAttempted) {
      this.loadAttempted = true;
      this.cachedSdk = await this.sdkLoader();
    }
    return this.cachedSdk;
  }

  async validateSchema(schema) {
    const sdk = await this.resolveSdk();
    if (sdk && typeof sdk.validateSchema === 'function') {
      const result = this.diagnosticNormalizer.normalizeValidationResult(
        sdk.validateSchema({ schema }),
      );
      return { ...result, source: 'sdk' };
    }
    return {
      valid: false,
      errors: [SDK_INSTALL_GUIDANCE],
      warnings: [],
      source: 'unavailable',
    };
  }

  async validateData(schema, document) {
    const sdk = await this.resolveSdk();
    if (sdk && typeof sdk.validateData === 'function') {
      const result = this.diagnosticNormalizer.normalizeValidationResult(
        sdk.validateData({ schema, data: document }),
      );
      return { ...result, source: 'sdk' };
    }
    return {
      valid: false,
      errors: [SDK_INSTALL_GUIDANCE],
      warnings: [],
      source: 'unavailable',
    };
  }
}
