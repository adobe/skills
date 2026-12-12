import { DaTokenProvider, TokenExpiredError } from './da-auth.mjs';
import { Helix5Transport } from './helix5-transport.mjs';
import { EDITOR_PATH_KEY, PrefixedDaLayout } from './storage-layout.mjs';

export { TokenExpiredError };

const PUBLISH_MODES = Object.freeze({
  DRY_RUN: 'dry-run',
  WRITE: 'write',
});
const UPLOAD_KINDS = Object.freeze({
  ASSET: 'asset',
  SCHEMA: 'schema',
  DOCUMENT: 'document',
});

export class DaSourcePublisher {
  constructor({
    storageLayout = new PrefixedDaLayout(),
    transport,
    tokenProvider,
    loadTokenHelpers,
    nowSeconds,
    adminBaseUrl,
    contentBaseUrl,
    fetch,
    uploadMedia,
    configMerger,
    retries,
    backoffMs,
  } = {}) {
    this.storageLayout = storageLayout;
    this.tokenProvider = tokenProvider || new DaTokenProvider({ loadTokenHelpers, nowSeconds });
    this.transport = transport || new Helix5Transport({
      adminBaseUrl,
      contentBaseUrl,
      storageLayout,
      fetch,
      uploadMedia,
      configMerger,
      retries,
      backoffMs,
    });
  }

  async resolveBearerToken(options = {}) {
    return this.tokenProvider.resolveBearerToken(options);
  }

  async uploadAssets(assets, {
    org,
    repo,
    write = false,
    manifestPath,
    uploadCachePath,
    mediaDirectory,
    workDirectory,
    tokenEnv,
    tokenFile,
  } = {}) {
    if (!write) {
      const uploadedUrlBySource = new Map();
      const entries = (assets || []).map((asset) => {
        const contentUrl = org && repo
          ? this.transport.buildContentUrl(org, repo, asset.targetPath)
          : undefined;
        if (contentUrl) {
          uploadedUrlBySource.set(asset.sourceUrl, contentUrl);
        }
        return {
          kind: UPLOAD_KINDS.ASSET,
          sourceUrl: asset.sourceUrl,
          targetPath: asset.targetPath,
          ...(contentUrl !== undefined ? { contentUrl } : {}),
        };
      });
      return {
        uploadedUrlBySource: org && repo ? uploadedUrlBySource : undefined,
        failedBySource: new Map(),
        entries,
      };
    }

    if (!org || !repo) {
      throw new Error('publish --write requires both --org and --repo');
    }

    return this.transport.uploadAssets({
      assets,
      org,
      repo,
      scope: this.storageLayout.mediaScope,
      manifestPath,
      uploadCachePath,
      mediaDirectory,
      workDirectory,
      tokenEnv,
      tokenFile,
      resolveToken: () => this.resolveBearerToken({ tokenEnv, tokenFile }),
    });
  }

  buildPlannedUploads(plan, { org, repo, assetUploadEntries = [] }) {
    return [
      ...(assetUploadEntries.length > 0
        ? assetUploadEntries
        : (plan.assets || []).map((asset) => {
          const contentUrl = org && repo
            ? this.transport.buildContentUrl(org, repo, asset.targetPath)
            : undefined;
          return {
            kind: UPLOAD_KINDS.ASSET,
            sourceUrl: asset.sourceUrl,
            targetPath: asset.targetPath,
            ...(contentUrl !== undefined ? { contentUrl } : {}),
          };
        })),
      ...(plan.schemas || []).map((schema) => ({
        kind: UPLOAD_KINDS.SCHEMA,
        schemaName: schema.schemaName,
        sourcePath: schema.sourcePath,
        targetPath: schema.targetPath,
      })),
      ...(plan.documents || []).map((documentEntry) => ({
        kind: UPLOAD_KINDS.DOCUMENT,
        schemaName: documentEntry.schemaName,
        sourcePath: documentEntry.sourcePath,
        targetPath: documentEntry.targetPath,
      })),
    ];
  }

  async uploadEntries(entries, kind, { org, repo, token, via, defaultContentType }) {
    const results = [];
    let failedCount = 0;

    for (const entry of entries || []) {
      const outcome = await this.transport.uploadSource({
        org,
        repo,
        targetPath: entry.targetPath,
        payload: entry.content ?? entry.body ?? entry.html,
        contentType: entry.contentType || defaultContentType,
        token,
        tokenSourceLabel: via,
      });
      if (!outcome.ok) {
        failedCount += 1;
      }
      results.push({
        kind,
        schemaName: entry.schemaName,
        sourcePath: entry.sourcePath,
        targetPath: entry.targetPath,
        ok: outcome.ok,
        status: outcome.status,
      });
    }

    return { results, failedCount };
  }

  async publish(plan, {
    org,
    repo,
    write = false,
    tokenEnv,
    tokenFile,
    assetUploadEntries = [],
  } = {}) {
    const editorPathEntry = org && repo
      ? this.storageLayout.buildEditorPathEntry(org, repo)
      : undefined;
    const configPlan = editorPathEntry !== undefined
      ? {
        url: this.transport.buildConfigUrl(org, repo),
        key: EDITOR_PATH_KEY,
        value: editorPathEntry,
      }
      : undefined;

    if (!write) {
      return {
        mode: PUBLISH_MODES.DRY_RUN,
        layout: this.storageLayout.name,
        uploads: this.buildPlannedUploads(plan, { org, repo, assetUploadEntries }),
        unresolvedAssets: plan.unresolvedAssets || [],
        configUpdate: configPlan,
        skipped: plan.skipped || [],
        failedCount: 0,
      };
    }

    if (!org || !repo) {
      throw new Error('publish --write requires both --org and --repo');
    }

    const { token, via } = await this.resolveBearerToken({ tokenEnv, tokenFile });
    const defaultContentType = this.storageLayout.contentType || 'text/html';
    const context = { org, repo, token, via, defaultContentType };

    const schemaUploads = await this.uploadEntries(plan.schemas, UPLOAD_KINDS.SCHEMA, context);
    const documentUploads = await this.uploadEntries(plan.documents, UPLOAD_KINDS.DOCUMENT, context);
    let failedCount = schemaUploads.failedCount + documentUploads.failedCount;

    const configUpdate = await this.transport.ensureEditorPathConfig({
      org,
      repo,
      token,
      tokenSourceLabel: via,
    });
    if (configUpdate !== undefined && !configUpdate.ok) {
      failedCount += 1;
    }

    return {
      mode: PUBLISH_MODES.WRITE,
      layout: this.storageLayout.name,
      uploads: [...assetUploadEntries, ...schemaUploads.results, ...documentUploads.results],
      unresolvedAssets: plan.unresolvedAssets || [],
      configUpdate,
      skipped: plan.skipped || [],
      failedCount,
    };
  }
}
