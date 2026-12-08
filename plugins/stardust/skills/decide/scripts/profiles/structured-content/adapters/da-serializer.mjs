import { basename, extname } from 'node:path';
import { escapeHtmlText, findAll, getAttr, parseHtml } from '../../../core/html-parser.mjs';
import { formatSdkError, loadDaScSdk } from './da-schema-validator.mjs';

const SCHEMA_DA_PREFIX = '/.da/forms/schemas';
const CONTENT_DA_PREFIX = '/structured-content';
const MEDIA_DA_PREFIX = '/media/structured-content';
const CONTENT_DA_LIVE_ORIGIN = 'https://content.da.live/';
const HTML_TAG_PATTERN = /<\/?[a-z][^>]*>/i;
const BLOCK_CONTAINER_TAGS = new Set(['div', 'section', 'article', 'ul', 'ol', 'dl', 'main', 'body']);
const LEAF_BLOCK_TAGS = new Set(['p', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'blockquote', 'dt', 'dd']);
const SKIPPED_TEXT_TAGS = new Set(['script', 'style', 'noscript']);

function normalizeSegment(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function sanitizeSingleDotFilename(sourceSrc) {
  const cleanPath = String(sourceSrc || '').split(/[?#]/)[0];
  const rawBaseName = basename(cleanPath) || 'asset.bin';
  const rawExtension = extname(rawBaseName).toLowerCase();
  const rawStem = rawExtension ? rawBaseName.slice(0, -rawExtension.length) : rawBaseName;
  const sanitizedStem = rawStem
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'asset';
  const sanitizedExtension = rawExtension.replace(/[^a-z0-9.]+/g, '');
  return `${sanitizedStem}${sanitizedExtension}`;
}

export class Helix5HtmlConverter {
  constructor({ projectRoot = process.cwd(), loadSdk } = {}) {
    this.projectRoot = projectRoot;
    this.sdkLoader = loadSdk || (() => loadDaScSdk(projectRoot));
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

  async toHtml(schema, document) {
    const sdk = await this.resolveSdk();
    if (!sdk || typeof sdk.createEngine !== 'function' || typeof sdk.convertJsonToHtml !== 'function') {
      throw new Error('@adobe/da-sc-sdk is required for model-aware HTML conversion; run `npm i -D @adobe/da-sc-sdk`');
    }
    const engine = sdk.createEngine({ schema, document });
    const { model } = engine.getState();
    const rawResult = sdk.convertJsonToHtml({ json: document, model });
    if (typeof rawResult === 'string') {
      return rawResult;
    }
    if (rawResult && typeof rawResult === 'object') {
      if (rawResult.error !== undefined && rawResult.error !== null) {
        throw new Error(`convertJsonToHtml failed: ${formatSdkError(rawResult.error)}`);
      }
      if (typeof rawResult.html === 'string') {
        return rawResult.html;
      }
    }
    throw new Error('convertJsonToHtml returned an unexpected result without html content');
  }

  async fromHtml(html) {
    const sdk = await this.resolveSdk();
    if (!sdk || typeof sdk.convertHtmlToJson !== 'function') {
      throw new Error('@adobe/da-sc-sdk is required for HTML round-trip conversion; run `npm i -D @adobe/da-sc-sdk`');
    }
    const rawResult = sdk.convertHtmlToJson({ html });
    if (rawResult && typeof rawResult === 'object') {
      if (rawResult.error !== undefined && rawResult.error !== null) {
        throw new Error(`convertHtmlToJson failed: ${formatSdkError(rawResult.error)}`);
      }
      if ('json' in rawResult && rawResult.json !== undefined) {
        return rawResult.json;
      }
      if ('metadata' in rawResult || 'data' in rawResult) {
        return rawResult;
      }
    }
    throw new Error('convertHtmlToJson returned an unexpected result without json content');
  }
}

export class DocumentAssetRewriter {
  rewriteDocument({
    document,
    typeName,
    slug,
    uploadedUrlBySource,
    unresolvedReasonBySource = new Map(),
  }) {
    if (uploadedUrlBySource === undefined) {
      return { document: structuredClone(document), unresolvedAssets: [] };
    }
    const unresolvedAssets = [];
    const rewrittenData = this.rewriteValue(
      document?.data || {},
      'data',
      { typeName, slug, uploadedUrlBySource, unresolvedReasonBySource, unresolvedAssets },
    ) || {};
    return {
      document: {
        metadata: structuredClone(document?.metadata || {}),
        data: rewrittenData,
      },
      unresolvedAssets,
    };
  }

  rewriteValue(value, fieldPath, context) {
    if (Array.isArray(value)) {
      const rewrittenItems = [];
      value.forEach((item, index) => {
        const rewrittenItem = this.rewriteValue(item, `${fieldPath}[${index}]`, context);
        if (rewrittenItem !== undefined) {
          rewrittenItems.push(rewrittenItem);
        }
      });
      return rewrittenItems.length > 0 ? rewrittenItems : undefined;
    }

    if (!value || typeof value !== 'object') {
      return value;
    }

    if (typeof value.src === 'string' && value.src.trim() !== '') {
      const sourceSrc = value.src.trim();
      const uploadedUrl = context.uploadedUrlBySource.get(sourceSrc);
      if (uploadedUrl !== undefined) {
        const rewrittenMedia = { src: uploadedUrl };
        if (typeof value.alt === 'string' && value.alt.trim() !== '') {
          rewrittenMedia.alt = value.alt.trim();
        }
        return rewrittenMedia;
      }
      if (sourceSrc.startsWith(CONTENT_DA_LIVE_ORIGIN)) {
        return structuredClone(value);
      }
      context.unresolvedAssets.push({
        typeName: context.typeName,
        slug: context.slug,
        fieldPath,
        sourceSrc,
        reason: context.unresolvedReasonBySource.get(sourceSrc) || 'asset upload unavailable',
      });
      return undefined;
    }

    const rewrittenObject = {};
    for (const [key, childValue] of Object.entries(value)) {
      const rewrittenChild = this.rewriteValue(childValue, `${fieldPath}.${key}`, context);
      if (rewrittenChild !== undefined) {
        rewrittenObject[key] = rewrittenChild;
      }
    }
    return Object.keys(rewrittenObject).length > 0 ? rewrittenObject : undefined;
  }
}

class RoundTripComparator {
  extractInlineText(node) {
    const parts = [];
    const walk = (current) => {
      if (!current) {
        return;
      }
      if (current.type === 'text') {
        parts.push(current.value);
        return;
      }
      if (current.type === 'document') {
        for (const child of current.children || []) {
          walk(child);
        }
        return;
      }
      if (current.type === 'element') {
        if (SKIPPED_TEXT_TAGS.has(current.tag)) {
          return;
        }
        if (current.tag === 'br') {
          parts.push(' ');
          return;
        }
        for (const child of current.children || []) {
          walk(child);
        }
      }
    };
    walk(node);
    return parts.join('').replace(/\s+/g, ' ').trim();
  }

  hasNestedBlockElement(element) {
    return findAll(
      element,
      (descendant) => descendant !== element
        && (BLOCK_CONTAINER_TAGS.has(descendant.tag) || LEAF_BLOCK_TAGS.has(descendant.tag)),
    ).length > 0;
  }

  collectSemanticBlocks(node, blocks) {
    const inlineBuffer = [];

    const flushInline = () => {
      if (inlineBuffer.length === 0) {
        return;
      }
      const combined = this.extractInlineText({ type: 'document', children: inlineBuffer });
      inlineBuffer.length = 0;
      if (combined !== '') {
        blocks.push(combined);
      }
    };

    for (const child of node.children || []) {
      if (child.type === 'element' && BLOCK_CONTAINER_TAGS.has(child.tag)) {
        flushInline();
        this.collectSemanticBlocks(child, blocks);
        continue;
      }
      if (child.type === 'element' && LEAF_BLOCK_TAGS.has(child.tag)) {
        flushInline();
        if (this.hasNestedBlockElement(child)) {
          this.collectSemanticBlocks(child, blocks);
        } else {
          const text = this.extractInlineText(child);
          if (text !== '') {
            blocks.push(text);
          }
        }
        continue;
      }
      inlineBuffer.push(child);
    }

    flushInline();
  }

  canonicalizeRichText(rawHtml) {
    const document = parseHtml(rawHtml);
    const blocks = [];
    this.collectSemanticBlocks(document, blocks);
    const links = findAll(document, (element) => element.tag === 'a')
      .map((anchor) => {
        const href = (getAttr(anchor, 'href') || '').trim();
        if (href === '') {
          return undefined;
        }
        return {
          href,
          text: this.extractInlineText(anchor),
        };
      })
      .filter((entry) => entry !== undefined);

    if (blocks.length === 0 && links.length === 0) {
      return undefined;
    }
    return { __richText: true, blocks, links };
  }

  canonicalizeString(rawString) {
    const trimmed = rawString.trim();
    if (trimmed === '') {
      return undefined;
    }
    if (HTML_TAG_PATTERN.test(trimmed)) {
      return this.canonicalizeRichText(trimmed);
    }
    return trimmed.replace(/\s+/g, ' ');
  }

  pruneAndCanonicalize(value) {
    if (value === undefined || value === null) {
      return undefined;
    }
    if (typeof value === 'string') {
      return this.canonicalizeString(value);
    }
    if (Array.isArray(value)) {
      const cleaned = value
        .map((item) => this.pruneAndCanonicalize(item))
        .filter((item) => item !== undefined);
      return cleaned.length > 0 ? cleaned : undefined;
    }
    if (typeof value === 'object') {
      const ordered = {};
      for (const key of Object.keys(value).sort()) {
        const cleanedValue = this.pruneAndCanonicalize(value[key]);
        if (cleanedValue !== undefined) {
          ordered[key] = cleanedValue;
        }
      }
      return Object.keys(ordered).length > 0 ? ordered : undefined;
    }
    return value;
  }

  areDataEquivalent(originalData, roundTrippedData) {
    const expected = this.pruneAndCanonicalize(originalData || {}) || {};
    const actual = this.pruneAndCanonicalize(roundTrippedData || {}) || {};
    return JSON.stringify(expected) === JSON.stringify(actual);
  }
}

export class Helix5Serializer {
  constructor({
    projectRoot = process.cwd(),
    htmlConverter,
    roundTripComparator = new RoundTripComparator(),
    assetRewriter = new DocumentAssetRewriter(),
  } = {}) {
    this.htmlConverter = htmlConverter || new Helix5HtmlConverter({ projectRoot });
    this.roundTripComparator = roundTripComparator;
    this.assetRewriter = assetRewriter;
  }

  buildSchemaDaPath(typeName) {
    return `${SCHEMA_DA_PREFIX}/${normalizeSegment(typeName)}.html`;
  }

  buildDocumentDaPath(pluralTypeName, slug) {
    return `${CONTENT_DA_PREFIX}/${normalizeSegment(pluralTypeName)}/${normalizeSegment(slug)}.html`;
  }

  buildAssetDaPath(sourceSrc) {
    return `${MEDIA_DA_PREFIX}/${sanitizeSingleDotFilename(sourceSrc)}`;
  }

  applyHostRewrites(sourceUrl, hostRewrites = []) {
    let rewritten = String(sourceUrl || '');
    for (const rule of hostRewrites) {
      if (rule?.from && rule?.to && rewritten.includes(rule.from)) {
        rewritten = rewritten.replace(rule.from, rule.to);
      }
    }
    return rewritten;
  }

  wrapSchemaAsHtml(schema) {
    const formattedJson = JSON.stringify(schema, undefined, 2);
    return `<main><div><pre><code>${escapeHtmlText(formattedJson)}</code></pre></div></main>`;
  }

  collectAssetReferences(document, hostRewrites = []) {
    const found = [];
    const seen = new Set();

    const walk = (value) => {
      if (Array.isArray(value)) {
        for (const item of value) {
          walk(item);
        }
        return;
      }
      if (!value || typeof value !== 'object') {
        return;
      }
      if (typeof value.src === 'string' && value.src.trim() !== '') {
        const sourceSrc = value.src.trim();
        if (!seen.has(sourceSrc)) {
          seen.add(sourceSrc);
          const effectiveSourceUrl = this.applyHostRewrites(sourceSrc, hostRewrites);
          const sanitizedName = sanitizeSingleDotFilename(effectiveSourceUrl);
          found.push({
            sourceSrc,
            effectiveSourceUrl,
            sanitizedName,
            alt: typeof value.alt === 'string' ? value.alt : undefined,
            daPath: `${MEDIA_DA_PREFIX}/${sanitizedName}`,
          });
        }
        return;
      }
      for (const child of Object.values(value)) {
        walk(child);
      }
    };

    walk(document?.data);
    return found;
  }

  collectPublishAssets({ manifest, schemasByType, documentsByKey, hostRewrites = [] }) {
    const validSchemaTypes = new Set(
      (manifest?.schemas || [])
        .filter((schemaEntry) => schemaEntry.valid === true && schemasByType.has(schemaEntry.typeName))
        .map((schemaEntry) => schemaEntry.typeName),
    );
    const assetMap = new Map();
    for (const documentEntry of manifest?.documents || []) {
      if (documentEntry.valid !== true || !validSchemaTypes.has(documentEntry.typeName)) {
        continue;
      }
      const record = documentsByKey.get(`${documentEntry.typeName}/${documentEntry.slug}`);
      if (record === undefined) {
        continue;
      }
      for (const asset of this.collectAssetReferences(record.document, hostRewrites)) {
        if (!assetMap.has(asset.sourceSrc)) {
          assetMap.set(asset.sourceSrc, asset);
        }
      }
    }
    return [...assetMap.values()];
  }

  verifyRoundTrip(originalDocument, roundTrippedDocument) {
    if (!roundTrippedDocument || typeof roundTrippedDocument !== 'object') {
      return false;
    }
    return this.roundTripComparator.areDataEquivalent(
      originalDocument?.data,
      roundTrippedDocument?.data,
    );
  }

  async planPublish({
    manifest,
    schemasByType,
    documentsByKey,
    htmlConverter = this.htmlConverter,
    uploadedUrlBySource,
    unresolvedReasonBySource = new Map(),
    hostRewrites = [],
  }) {
    const schemas = [];
    const documents = [];
    const skipped = [];
    const unresolvedAssets = [];
    const assetMap = new Map();

    const validSchemaTypes = new Set();
    for (const schemaEntry of manifest?.schemas || []) {
      if (schemaEntry.valid !== true) {
        skipped.push({
          kind: 'schema',
          typeName: schemaEntry.typeName,
          reason: `schema invalid: ${(schemaEntry.errors || []).join('; ') || 'failed validation'}`,
        });
        continue;
      }
      const schema = schemasByType.get(schemaEntry.typeName);
      if (schema === undefined) {
        skipped.push({
          kind: 'schema',
          typeName: schemaEntry.typeName,
          reason: 'schema JSON file missing',
        });
        continue;
      }
      validSchemaTypes.add(schemaEntry.typeName);
      schemas.push({
        typeName: schemaEntry.typeName,
        pluralName: schemaEntry.pluralName || `${schemaEntry.typeName}s`,
        daPath: this.buildSchemaDaPath(schemaEntry.typeName),
        html: this.wrapSchemaAsHtml(schema),
      });
    }

    for (const documentEntry of manifest?.documents || []) {
      if (documentEntry.valid !== true || !validSchemaTypes.has(documentEntry.typeName)) {
        skipped.push({
          kind: 'document',
          typeName: documentEntry.typeName,
          slug: documentEntry.slug,
          reason: `document invalid: ${(documentEntry.errors || []).join('; ') || 'failed validation'}`,
        });
        continue;
      }
      const key = `${documentEntry.typeName}/${documentEntry.slug}`;
      const schema = schemasByType.get(documentEntry.typeName);
      const record = documentsByKey.get(key);
      if (schema === undefined || record === undefined) {
        skipped.push({
          kind: 'document',
          typeName: documentEntry.typeName,
          slug: documentEntry.slug,
          reason: 'document or schema file missing',
        });
        continue;
      }

      for (const asset of this.collectAssetReferences(record.document, hostRewrites)) {
        if (!assetMap.has(asset.sourceSrc)) {
          assetMap.set(asset.sourceSrc, asset);
        }
      }

      const rewritten = this.assetRewriter.rewriteDocument({
        document: record.document,
        typeName: documentEntry.typeName,
        slug: documentEntry.slug,
        uploadedUrlBySource,
        unresolvedReasonBySource,
      });
      unresolvedAssets.push(...rewritten.unresolvedAssets);

      const html = await htmlConverter.toHtml(schema, rewritten.document);
      const roundTripped = await htmlConverter.fromHtml(html);
      const roundTripOk = this.verifyRoundTrip(rewritten.document, roundTripped);

      if (!roundTripOk) {
        skipped.push({
          kind: 'document',
          typeName: documentEntry.typeName,
          slug: documentEntry.slug,
          reason: 'round-trip HTML conversion did not preserve document data',
        });
        continue;
      }

      const pluralName = documentEntry.pluralName || `${documentEntry.typeName}s`;
      documents.push({
        typeName: documentEntry.typeName,
        pluralName,
        slug: documentEntry.slug,
        daPath: this.buildDocumentDaPath(pluralName, documentEntry.slug),
        html,
        roundTripOk,
      });
    }

    return {
      schemas,
      documents,
      assets: [...assetMap.values()],
      unresolvedAssets,
      skipped,
    };
  }
}
