import { PROFILE_NAME } from '../constants.mjs';

export const DEFAULT_SCHEMA_PREFIX = '/.da/forms/schemas';
export const DEFAULT_FORM_EDITOR_URL = 'https://da.live/form#';

export function normalizePathSegment(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function normalizePathPrefix(raw, fallback = PROFILE_NAME) {
  const segments = String(raw || '')
    .split('/')
    .map((segment) => normalizePathSegment(segment))
    .filter(Boolean);
  return segments.length > 0 ? segments.join('/') : normalizePathSegment(fallback);
}

export class PrefixedDaLayout {
  constructor({
    contentRoot = PROFILE_NAME,
    mediaScope = PROFILE_NAME,
    schemaPrefix = DEFAULT_SCHEMA_PREFIX,
    formEditorUrl = DEFAULT_FORM_EDITOR_URL,
  } = {}) {
    this.contentRoot = normalizePathPrefix(contentRoot, PROFILE_NAME);
    this.mediaScope = normalizePathPrefix(mediaScope, PROFILE_NAME);
    this.schemaPrefix = schemaPrefix.replace(/\/+$/, '');
    this.formEditorUrl = formEditorUrl;
    this.fileExtension = '.html';
    this.contentType = 'text/html';
  }

  buildSchemaPath(schemaName) {
    return `${this.schemaPrefix}/${normalizePathSegment(schemaName)}${this.fileExtension}`;
  }

  buildDocumentPath(pluralName, documentName) {
    return `/${this.contentRoot}/${normalizePathSegment(pluralName)}/${normalizePathSegment(documentName)}${this.fileExtension}`;
  }

  buildAssetPath(sanitizedFileName) {
    return `/media/${this.mediaScope}/${sanitizedFileName}`;
  }

  buildEditorPathPrefix(org, repo) {
    return `/${org}/${repo}/${this.contentRoot}=`;
  }

  buildEditorPathEntry(org, repo) {
    return `${this.buildEditorPathPrefix(org, repo)}${this.formEditorUrl}`;
  }
}

export class NativeDaLayout {
  constructor({
    mediaScope = PROFILE_NAME,
    schemaPrefix = DEFAULT_SCHEMA_PREFIX,
  } = {}) {
    this.mediaScope = normalizePathPrefix(mediaScope, PROFILE_NAME);
    this.schemaPrefix = schemaPrefix.replace(/\/+$/, '');
    this.fileExtension = '.json';
    this.contentType = 'application/json';
  }

  buildSchemaPath(schemaName) {
    return `${this.schemaPrefix}/${normalizePathSegment(schemaName)}${this.fileExtension}`;
  }

  buildDocumentPath(pluralName, documentName) {
    return `/${normalizePathSegment(pluralName)}/${normalizePathSegment(documentName)}${this.fileExtension}`;
  }

  buildAssetPath(sanitizedFileName) {
    return `/media/${this.mediaScope}/${sanitizedFileName}`;
  }

  buildEditorPathPrefix() {
    return undefined;
  }

  buildEditorPathEntry() {
    return undefined;
  }
}
