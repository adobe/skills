import { basename, extname } from 'node:path';
import { escapeHtmlText, findAll, getAttr, parseHtml } from '../../../core/html-parser.mjs';
import { formatSdkError, loadDaScSdk } from './da-schema-validator.mjs';
import { NativeDaLayout, PrefixedDaLayout } from './storage-layout.mjs';

const CONTENT_DA_LIVE_ORIGIN = 'https://content.da.live/';
const AEM_MEDIA_BUS_PATTERN = /^https:\/\/[^/]+\.aem\.(?:page|live)\/media_/i;
const SKIP_KINDS = Object.freeze({
  SCHEMA: 'schema',
  DOCUMENT: 'document',
});

const HTML_TAG_PATTERN = /<\/?[a-z][^>]*>/i;
const BLOCK_CONTAINER_TAGS = new Set(['div', 'section', 'article', 'ul', 'ol', 'dl', 'main', 'body']);
const LEAF_BLOCK_TAGS = new Set(['p', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'blockquote', 'dt', 'dd']);
const SKIPPED_TEXT_TAGS = new Set(['script', 'style', 'noscript']);

export function sanitizeSingleDotFilename(sourceUrl) {
  const cleanPath = String(sourceUrl || '').split(/[?#]/)[0];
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
      throw new Error('@adobe/da-sc-sdk is required for model-aware HTML conversion. Run `npm i -D @adobe/da-sc-sdk`.');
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
      throw new Error('@adobe/da-sc-sdk is required for HTML round-trip conversion. Run `npm i -D @adobe/da-sc-sdk`.');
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
    schemaName,
    sourcePath,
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
      { schemaName, sourcePath, uploadedUrlBySource, unresolvedReasonBySource, unresolvedAssets },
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
      const sourceUrl = value.src.trim();
      const uploadedUrl = context.uploadedUrlBySource.get(sourceUrl);
      if (uploadedUrl !== undefined) {
        const rewrittenMedia = { src: uploadedUrl };
        if (typeof value.alt === 'string' && value.alt.trim() !== '') {
          rewrittenMedia.alt = value.alt.trim();
        }
        return rewrittenMedia;
      }
      if (sourceUrl.startsWith(CONTENT_DA_LIVE_ORIGIN) || AEM_MEDIA_BUS_PATTERN.test(sourceUrl)) {
        return structuredClone(value);
      }
      context.unresolvedAssets.push({
        schemaName: context.schemaName,
        sourcePath: context.sourcePath,
        fieldPath,
        sourceUrl,
        reason: context.unresolvedReasonBySource.get(sourceUrl) || 'asset upload unavailable',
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

class PublishPlanCoordinator {
  constructor({ storageLayout, assetRewriter = new DocumentAssetRewriter() }) {
    this.storageLayout = storageLayout;
    this.assetRewriter = assetRewriter;
  }

  buildSchemaPath(schemaName) {
    return this.storageLayout.buildSchemaPath(schemaName);
  }

  buildDocumentPath(pluralName, documentName) {
    return this.storageLayout.buildDocumentPath(pluralName, documentName);
  }

  buildAssetPath(sourceUrl) {
    return this.storageLayout.buildAssetPath(sanitizeSingleDotFilename(sourceUrl));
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
        const sourceUrl = value.src.trim();
        if (!seen.has(sourceUrl)) {
          seen.add(sourceUrl);
          const effectiveSourceUrl = this.applyHostRewrites(sourceUrl, hostRewrites);
          const sanitizedName = sanitizeSingleDotFilename(effectiveSourceUrl);
          found.push({
            sourceUrl,
            effectiveSourceUrl,
            sanitizedName,
            alt: typeof value.alt === 'string' ? value.alt : undefined,
            targetPath: this.storageLayout.buildAssetPath(sanitizedName),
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
    const validSchemaNames = new Set(
      (manifest?.schemas || [])
        .filter((schemaEntry) => schemaEntry.valid === true && schemasByType.has(schemaEntry.schemaName))
        .map((schemaEntry) => schemaEntry.schemaName),
    );
    const assetMap = new Map();
    for (const documentEntry of manifest?.documents || []) {
      if (documentEntry.valid !== true || !validSchemaNames.has(documentEntry.schemaName)) {
        continue;
      }
      const record = documentsByKey.get(`${documentEntry.schemaName}/${documentEntry.documentName}`);
      if (record === undefined) {
        continue;
      }
      for (const asset of this.collectAssetReferences(record.document, hostRewrites)) {
        if (!assetMap.has(asset.sourceUrl)) {
          assetMap.set(asset.sourceUrl, asset);
        }
      }
    }
    return [...assetMap.values()];
  }

  async plan({
    manifest,
    schemasByType,
    documentsByKey,
    uploadedUrlBySource,
    unresolvedReasonBySource = new Map(),
    hostRewrites = [],
    serializeSchema,
    serializeDocument,
  }) {
    const schemas = [];
    const documents = [];
    const skipped = [];
    const unresolvedAssets = [];
    const assetMap = new Map();
    const validSchemaNames = new Set();

    for (const schemaEntry of manifest?.schemas || []) {
      const sourcePath = schemaEntry.path || `stardust/decide/schemas/${schemaEntry.schemaName}.json`;
      if (schemaEntry.valid !== true) {
        skipped.push({
          kind: SKIP_KINDS.SCHEMA,
          schemaName: schemaEntry.schemaName,
          sourcePath,
          reason: `schema invalid: ${(schemaEntry.errors || []).join(', ') || 'failed validation'}`,
        });
        continue;
      }
      const schema = schemasByType.get(schemaEntry.schemaName);
      if (schema === undefined) {
        skipped.push({
          kind: SKIP_KINDS.SCHEMA,
          schemaName: schemaEntry.schemaName,
          sourcePath,
          reason: 'schema JSON file missing',
        });
        continue;
      }
      validSchemaNames.add(schemaEntry.schemaName);
      schemas.push(await serializeSchema({
        schemaEntry,
        schema,
        pluralName: schemaEntry.pluralName || `${schemaEntry.schemaName}s`,
        sourcePath,
        targetPath: this.buildSchemaPath(schemaEntry.schemaName),
      }));
    }

    for (const documentEntry of manifest?.documents || []) {
      const sourcePath = documentEntry.path
        || `stardust/decide/content/${documentEntry.schemaName}/${documentEntry.documentName}.json`;
      if (documentEntry.valid !== true || !validSchemaNames.has(documentEntry.schemaName)) {
        skipped.push({
          kind: SKIP_KINDS.DOCUMENT,
          schemaName: documentEntry.schemaName,
          sourcePath,
          reason: `document invalid: ${(documentEntry.errors || []).join(', ') || 'failed validation'}`,
        });
        continue;
      }
      const key = `${documentEntry.schemaName}/${documentEntry.documentName}`;
      const schema = schemasByType.get(documentEntry.schemaName);
      const record = documentsByKey.get(key);
      if (schema === undefined || record === undefined) {
        skipped.push({
          kind: SKIP_KINDS.DOCUMENT,
          schemaName: documentEntry.schemaName,
          sourcePath,
          reason: 'document or schema file missing',
        });
        continue;
      }

      for (const asset of this.collectAssetReferences(record.document, hostRewrites)) {
        if (!assetMap.has(asset.sourceUrl)) {
          assetMap.set(asset.sourceUrl, asset);
        }
      }

      const rewritten = this.assetRewriter.rewriteDocument({
        document: record.document,
        schemaName: documentEntry.schemaName,
        sourcePath,
        uploadedUrlBySource,
        unresolvedReasonBySource,
      });
      unresolvedAssets.push(...rewritten.unresolvedAssets);

      const pluralName = documentEntry.pluralName || `${documentEntry.schemaName}s`;
      const outcome = await serializeDocument({
        documentEntry,
        schema,
        rewrittenDocument: rewritten.document,
        pluralName,
        sourcePath,
        targetPath: this.buildDocumentPath(pluralName, documentEntry.documentName),
      });
      if (outcome.skipReason !== undefined) {
        skipped.push({
          kind: SKIP_KINDS.DOCUMENT,
          schemaName: documentEntry.schemaName,
          sourcePath,
          reason: outcome.skipReason,
        });
        continue;
      }
      documents.push(outcome.entry);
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

export class Helix5Serializer {
  constructor({
    projectRoot = process.cwd(),
    storageLayout = new PrefixedDaLayout(),
    htmlConverter,
    roundTripComparator = new RoundTripComparator(),
    assetRewriter = new DocumentAssetRewriter(),
  } = {}) {
    this.storageLayout = storageLayout;
    this.htmlConverter = htmlConverter || new Helix5HtmlConverter({ projectRoot });
    this.roundTripComparator = roundTripComparator;
    this.assetRewriter = assetRewriter;
    this.planner = new PublishPlanCoordinator({ storageLayout, assetRewriter });
  }

  buildSchemaPath(schemaName) {
    return this.planner.buildSchemaPath(schemaName);
  }

  buildDocumentPath(pluralName, documentName) {
    return this.planner.buildDocumentPath(pluralName, documentName);
  }

  buildAssetPath(sourceUrl) {
    return this.planner.buildAssetPath(sourceUrl);
  }

  applyHostRewrites(sourceUrl, hostRewrites = []) {
    return this.planner.applyHostRewrites(sourceUrl, hostRewrites);
  }

  wrapSchemaAsHtml(schema) {
    const formattedJson = JSON.stringify(schema, undefined, 2);
    return `<main><div><pre><code>${escapeHtmlText(formattedJson)}</code></pre></div></main>`;
  }

  collectAssetReferences(document, hostRewrites = []) {
    return this.planner.collectAssetReferences(document, hostRewrites);
  }

  collectPublishAssets({ manifest, schemasByType, documentsByKey, hostRewrites = [] }) {
    return this.planner.collectPublishAssets({ manifest, schemasByType, documentsByKey, hostRewrites });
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
    const contentType = this.storageLayout.contentType || 'text/html';
    return this.planner.plan({
      manifest,
      schemasByType,
      documentsByKey,
      uploadedUrlBySource,
      unresolvedReasonBySource,
      hostRewrites,
      serializeSchema: ({ schemaEntry, schema, pluralName, sourcePath, targetPath }) => {
        const html = this.wrapSchemaAsHtml(schema);
        return {
          schemaName: schemaEntry.schemaName,
          pluralName,
          sourcePath,
          targetPath,
          content: html,
          html,
          contentType,
        };
      },
      serializeDocument: async ({ documentEntry, schema, rewrittenDocument, pluralName, sourcePath, targetPath }) => {
        const html = await htmlConverter.toHtml(schema, rewrittenDocument);
        const roundTripped = await htmlConverter.fromHtml(html);
        const roundTripOk = this.verifyRoundTrip(rewrittenDocument, roundTripped);
        if (!roundTripOk) {
          return { skipReason: 'round-trip HTML conversion did not preserve document data' };
        }
        return {
          entry: {
            schemaName: documentEntry.schemaName,
            pluralName,
            sourcePath,
            targetPath,
            content: html,
            html,
            contentType,
            roundTripOk,
          },
        };
      },
    });
  }
}

export class NativeJsonSerializer {
  constructor({
    storageLayout = new NativeDaLayout(),
    assetRewriter = new DocumentAssetRewriter(),
  } = {}) {
    this.storageLayout = storageLayout;
    this.assetRewriter = assetRewriter;
    this.planner = new PublishPlanCoordinator({ storageLayout, assetRewriter });
  }

  buildSchemaPath(schemaName) {
    return this.planner.buildSchemaPath(schemaName);
  }

  buildDocumentPath(pluralName, documentName) {
    return this.planner.buildDocumentPath(pluralName, documentName);
  }

  buildAssetPath(sourceUrl) {
    return this.planner.buildAssetPath(sourceUrl);
  }

  applyHostRewrites(sourceUrl, hostRewrites = []) {
    return this.planner.applyHostRewrites(sourceUrl, hostRewrites);
  }

  collectAssetReferences(document, hostRewrites = []) {
    return this.planner.collectAssetReferences(document, hostRewrites);
  }

  collectPublishAssets({ manifest, schemasByType, documentsByKey, hostRewrites = [] }) {
    return this.planner.collectPublishAssets({ manifest, schemasByType, documentsByKey, hostRewrites });
  }

  async planPublish({
    manifest,
    schemasByType,
    documentsByKey,
    uploadedUrlBySource,
    unresolvedReasonBySource = new Map(),
    hostRewrites = [],
  }) {
    const contentType = this.storageLayout.contentType || 'application/json';
    return this.planner.plan({
      manifest,
      schemasByType,
      documentsByKey,
      uploadedUrlBySource,
      unresolvedReasonBySource,
      hostRewrites,
      serializeSchema: ({ schemaEntry, schema, pluralName, sourcePath, targetPath }) => ({
        schemaName: schemaEntry.schemaName,
        pluralName,
        sourcePath,
        targetPath,
        content: `${JSON.stringify(schema, undefined, 2)}\n`,
        contentType,
      }),
      serializeDocument: ({ documentEntry, rewrittenDocument, pluralName, sourcePath, targetPath }) => ({
        entry: {
          schemaName: documentEntry.schemaName,
          pluralName,
          sourcePath,
          targetPath,
          content: `${JSON.stringify(rewrittenDocument, undefined, 2)}\n`,
          contentType,
        },
      }),
    });
  }
}
