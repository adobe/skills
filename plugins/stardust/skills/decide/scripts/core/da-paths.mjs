export function normalizeDaPathSegment(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function buildDocumentDaPath(pluralTypeName, slug) {
  return `/structured-content/${normalizeDaPathSegment(pluralTypeName)}/${normalizeDaPathSegment(slug)}.html`;
}
