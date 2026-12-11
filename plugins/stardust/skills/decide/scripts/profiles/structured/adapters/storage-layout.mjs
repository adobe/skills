import { PROFILE_NAME, PUBLISH_LAYOUTS } from '../constants.mjs';

export const DEFAULT_SCHEMA_PREFIX = '/.da/forms/schemas';
export const DEFAULT_FORM_EDITOR_URL = 'https://da.live/form#';
export const EDITOR_PATH_KEY = 'editor.path';

export function appendEditorPathRow(rows, targetPrefix, targetEntry) {
  const nextRows = Array.isArray(rows) ? [...rows] : [];
  const alreadyPresent = nextRows.some(
    (row) => String(row?.key || '').trim() === EDITOR_PATH_KEY
      && String(row?.value || '').includes(targetPrefix),
  );
  if (!alreadyPresent) {
    nextRows.push({ key: EDITOR_PATH_KEY, value: targetEntry });
  }
  return nextRows;
}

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

function resolveContentRoot(raw) {
  if (raw === '') {
    return '';
  }
  return normalizePathPrefix(raw, PROFILE_NAME);
}

class DaStorageLayout {
  constructor({
    name,
    fileExtension,
    contentType,
    contentRoot = PROFILE_NAME,
    mediaScope = PROFILE_NAME,
    schemaPrefix = DEFAULT_SCHEMA_PREFIX,
    formEditorUrl = DEFAULT_FORM_EDITOR_URL,
  }) {
    this.name = name;
    this.fileExtension = fileExtension;
    this.contentType = contentType;
    this.contentRoot = resolveContentRoot(contentRoot);
    this.mediaScope = normalizePathPrefix(mediaScope, PROFILE_NAME);
    this.schemaPrefix = schemaPrefix.replace(/\/+$/, '');
    this.formEditorUrl = formEditorUrl;
  }

  buildSchemaPath(schemaName) {
    return `${this.schemaPrefix}/${normalizePathSegment(schemaName)}${this.fileExtension}`;
  }

  buildDocumentPath(pluralName, documentName) {
    const prefix = this.contentRoot ? `/${this.contentRoot}` : '';
    return `${prefix}/${normalizePathSegment(pluralName)}/${normalizePathSegment(documentName)}${this.fileExtension}`;
  }

  buildAssetPath(sanitizedFileName) {
    return `/media/${this.mediaScope}/${sanitizedFileName}`;
  }

  buildEditorPathPrefix(org, repo) {
    if (!this.contentRoot) {
      return undefined;
    }
    return `/${org}/${repo}/${this.contentRoot}=`;
  }

  buildEditorPathEntry(org, repo) {
    const prefix = this.buildEditorPathPrefix(org, repo);
    if (prefix === undefined) {
      return undefined;
    }
    return `${prefix}${this.formEditorUrl}`;
  }
}

export class PrefixedDaLayout extends DaStorageLayout {
  constructor(options = {}) {
    super({
      ...options,
      name: PUBLISH_LAYOUTS.PREFIXED,
      fileExtension: '.html',
      contentType: 'text/html',
    });
  }
}

export class NativeDaLayout extends DaStorageLayout {
  constructor(options = {}) {
    super({
      ...options,
      name: PUBLISH_LAYOUTS.NATIVE,
      fileExtension: '.json',
      contentType: 'application/json',
    });
  }
}
