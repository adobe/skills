import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { loadStardustContracts } from '../../../adapters/artifact-store.mjs';
import { DaTokenProvider, TOKEN_EXIT_CODE, TokenExpiredError } from './da-auth.mjs';
import { sanitizeSingleDotFilename } from './da-serializer.mjs';
import { PrefixedDaLayout } from './storage-layout.mjs';

export { TokenExpiredError };

const DEFAULT_ADMIN_BASE = 'https://admin.da.live';
const DEFAULT_CONTENT_BASE = 'https://content.da.live';
const EDITOR_PATH_KEY = 'editor.path';

const PUBLISH_MODES = Object.freeze({
  DRY_RUN: 'dry-run',
  WRITE: 'write',
});
const UPLOAD_KINDS = Object.freeze({
  ASSET: 'asset',
  SCHEMA: 'schema',
  DOCUMENT: 'document',
});
const ASSET_UPLOAD_STATUS = Object.freeze({
  CACHED: 'cached',
  SKIPPED_UPLOADER_MISSING: 'skipped-uploader-missing',
  SKIPPED_UNSUPPORTED: 'skipped-unsupported',
  SKIPPED_UPLOAD_ERROR: 'skipped-upload-error',
});

const HTTP_OK = 200;
const HTTP_UNAUTHORIZED = 401;
const HTTP_NOT_FOUND = 404;
const DEFAULT_RETRIES = 3;
const DEFAULT_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 15000;
const RETRYABLE_ADMIN_STATUSES = new Set([0, HTTP_UNAUTHORIZED, 408, 425, 429, 500, 502, 503, 504]);

function delay(milliseconds) {
  if (milliseconds <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

async function drainResponseBody(response) {
  if (response && typeof response.arrayBuffer === 'function') {
    await response.arrayBuffer().catch(() => {});
  }
}

export class DaConfigMerger {
  constructor({ storageLayout = new PrefixedDaLayout() } = {}) {
    this.storageLayout = storageLayout;
  }

  buildEditorPathEntry(org, repo) {
    return this.storageLayout.buildEditorPathEntry(org, repo);
  }

  mergeEditorPathConfig(existingConfig, { org, repo }) {
    const targetEntry = this.storageLayout.buildEditorPathEntry(org, repo);
    const targetPrefix = this.storageLayout.buildEditorPathPrefix(org, repo);
    if (targetEntry === undefined || targetPrefix === undefined) {
      return existingConfig;
    }

    const hasExisting = existingConfig
      && typeof existingConfig === 'object'
      && Object.keys(existingConfig).length > 0;
    const cloned = hasExisting ? structuredClone(existingConfig) : undefined;

    if (!cloned) {
      return {
        ':type': 'sheet',
        total: 1,
        offset: 0,
        limit: 1,
        data: [{ key: EDITOR_PATH_KEY, value: targetEntry }],
      };
    }

    if (cloned[':type'] === 'multi-sheet') {
      const sheetName = cloned.data ? 'data' : (cloned[':names']?.[0] || 'data');
      const targetSheet = cloned[sheetName] || { total: 0, offset: 0, limit: 0, data: [] };
      const rows = Array.isArray(targetSheet.data) ? [...targetSheet.data] : [];
      const alreadyPresent = rows.some(
        (row) => String(row?.key || '').trim() === EDITOR_PATH_KEY
          && String(row?.value || '').includes(targetPrefix),
      );
      if (!alreadyPresent) {
        rows.push({ key: EDITOR_PATH_KEY, value: targetEntry });
      }
      cloned[sheetName] = {
        ...targetSheet,
        total: rows.length,
        limit: rows.length,
        offset: targetSheet.offset ?? 0,
        data: rows,
      };
      if (Array.isArray(cloned[':names']) && !cloned[':names'].includes(sheetName)) {
        cloned[':names'].push(sheetName);
      }
      return cloned;
    }

    const rows = Array.isArray(cloned.data) ? [...cloned.data] : [];
    const alreadyPresent = rows.some(
      (row) => String(row?.key || '').trim() === EDITOR_PATH_KEY
        && String(row?.value || '').includes(targetPrefix),
    );
    if (!alreadyPresent) {
      rows.push({ key: EDITOR_PATH_KEY, value: targetEntry });
    }
    return {
      ...cloned,
      total: rows.length,
      limit: rows.length,
      offset: cloned.offset ?? 0,
      data: rows,
    };
  }
}

export class DaMediaUploadAdapter {
  constructor({
    adminBaseUrl = DEFAULT_ADMIN_BASE,
    contentBaseUrl = DEFAULT_CONTENT_BASE,
    storageLayout = new PrefixedDaLayout(),
    resolveSiblingScript,
    runProcess = spawnSync,
  } = {}) {
    this.adminBaseUrl = adminBaseUrl.replace(/\/+$/, '');
    this.contentBaseUrl = contentBaseUrl.replace(/\/+$/, '');
    this.storageLayout = storageLayout;
    this.resolveSiblingScript = resolveSiblingScript || (async () => {
      const contracts = await loadStardustContracts();
      return contracts.siblingPath('deploy', 'da-media-upload.mjs') || undefined;
    });
    this.runProcess = runProcess;
  }

  buildManifestEntries(assets, { mediaDirectory, workDirectory }) {
    const cacheDirectory = workDirectory ? join(workDirectory, 'media-cache') : 'stardust/.work/decide/media-cache';
    return assets.map((asset) => {
      const sanitizedName = asset.sanitizedName || sanitizeSingleDotFilename(asset.effectiveSourceUrl || asset.sourceUrl);
      const sourceUrl = asset.effectiveSourceUrl || asset.sourceUrl;
      let localFile = join(cacheDirectory, sanitizedName);
      if (mediaDirectory) {
        const cleanBase = basename(String(sourceUrl).split(/[?#]/)[0]);
        const capturedCandidate = join(mediaDirectory, cleanBase);
        if (existsSync(capturedCandidate)) {
          localFile = capturedCandidate;
        }
      }
      return {
        sourceUrl: asset.sourceUrl,
        manifestEntry: {
          file: localFile,
          source: /^https?:\/\//i.test(sourceUrl) ? sourceUrl : undefined,
          name: sanitizedName,
        },
      };
    });
  }

  async upload({
    assets,
    org,
    repo,
    scope = this.storageLayout.mediaScope,
    manifestPath,
    uploadCachePath,
    mediaDirectory,
    workDirectory,
    tokenEnv,
    tokenFile,
  }) {
    const uploadedUrlBySource = new Map();
    const failedBySource = new Map();
    const entries = [];

    if (!assets || assets.length === 0) {
      return { uploadedUrlBySource, failedBySource, entries };
    }

    const scriptPath = await this.resolveSiblingScript();
    if (!scriptPath) {
      for (const asset of assets) {
        failedBySource.set(asset.sourceUrl, 'deploy/scripts/da-media-upload.mjs not found');
        entries.push({
          kind: UPLOAD_KINDS.ASSET,
          sourceUrl: asset.sourceUrl,
          targetPath: asset.targetPath,
          ok: false,
          status: ASSET_UPLOAD_STATUS.SKIPPED_UPLOADER_MISSING,
          error: 'deploy/scripts/da-media-upload.mjs not found',
        });
      }
      return { uploadedUrlBySource, failedBySource, entries };
    }

    const prepared = this.buildManifestEntries(assets, { mediaDirectory, workDirectory });
    const manifestPayload = prepared.map((item) => item.manifestEntry);
    mkdirSync(dirname(manifestPath), { recursive: true });
    writeFileSync(manifestPath, `${JSON.stringify(manifestPayload, undefined, 2)}\n`);

    const args = [
      scriptPath,
      '--org', org,
      '--repo', repo,
      '--scope', scope,
      '--manifest', manifestPath,
      '--ledger', uploadCachePath,
      '--admin-url', this.adminBaseUrl,
      '--content-url', this.contentBaseUrl,
    ];
    if (tokenEnv) {
      args.push('--token-env', tokenEnv);
    }
    if (tokenFile) {
      args.push('--token-file', tokenFile);
    }

    const result = this.runProcess(process.execPath, args, { encoding: 'utf8' });
    if (result.status === TOKEN_EXIT_CODE) {
      throw new TokenExpiredError((result.stderr || 'IMS token halted during media upload').trim());
    }

    const uploadCache = existsSync(uploadCachePath)
      ? JSON.parse(readFileSync(uploadCachePath, 'utf8'))
      : {};
    const statusByFile = this.parseUploaderOutput(result.stdout || '');

    for (let index = 0; index < assets.length; index += 1) {
      const asset = assets[index];
      const entry = prepared[index].manifestEntry;
      const cacheKey = `media/${scope}/${entry.name}`;
      const lineOutcome = statusByFile.get(entry.file);
      const cachedEntry = uploadCache[cacheKey];

      if (lineOutcome?.kind === 'OK' && lineOutcome.url) {
        uploadedUrlBySource.set(asset.sourceUrl, lineOutcome.url);
        entries.push({
          kind: UPLOAD_KINDS.ASSET,
          sourceUrl: asset.sourceUrl,
          targetPath: asset.targetPath,
          contentUrl: lineOutcome.url,
          ok: true,
          status: HTTP_OK,
        });
      } else if (cachedEntry?.url) {
        uploadedUrlBySource.set(asset.sourceUrl, cachedEntry.url);
        entries.push({
          kind: UPLOAD_KINDS.ASSET,
          sourceUrl: asset.sourceUrl,
          targetPath: asset.targetPath,
          contentUrl: cachedEntry.url,
          ok: true,
          status: ASSET_UPLOAD_STATUS.CACHED,
        });
      } else {
        const reason = lineOutcome?.detail || `media upload failed (exit ${result.status ?? 1})`;
        failedBySource.set(asset.sourceUrl, reason);
        entries.push({
          kind: UPLOAD_KINDS.ASSET,
          sourceUrl: asset.sourceUrl,
          targetPath: asset.targetPath,
          ok: false,
          status: lineOutcome?.kind === 'SKIP'
            ? ASSET_UPLOAD_STATUS.SKIPPED_UNSUPPORTED
            : ASSET_UPLOAD_STATUS.SKIPPED_UPLOAD_ERROR,
          error: reason,
        });
      }
    }

    return { uploadedUrlBySource, failedBySource, entries };
  }

  parseUploaderOutput(stdout) {
    const outcomes = new Map();
    for (const rawLine of String(stdout || '').split('\n')) {
      const line = rawLine.trim();
      const okMatch = /^OK\s+(.+?)\s+->\s+(\S+)/.exec(line);
      if (okMatch) {
        outcomes.set(okMatch[1].trim(), { kind: 'OK', url: okMatch[2].trim() });
        continue;
      }
      const otherMatch = /^(SKIP|FAIL|HALT)\s+(\S+)\s*(.*)$/.exec(line);
      if (otherMatch) {
        outcomes.set(otherMatch[2].trim(), {
          kind: otherMatch[1],
          detail: otherMatch[3].trim() || otherMatch[1].toLowerCase(),
        });
      }
    }
    return outcomes;
  }
}

export class DaSourcePublisher {
  constructor({
    adminBaseUrl = DEFAULT_ADMIN_BASE,
    contentBaseUrl = DEFAULT_CONTENT_BASE,
    storageLayout = new PrefixedDaLayout(),
    fetch = globalThis.fetch,
    tokenProvider,
    loadTokenHelpers,
    nowSeconds,
    uploadMedia,
    configMerger,
    retries = DEFAULT_RETRIES,
    backoffMs = DEFAULT_BACKOFF_MS,
  } = {}) {
    this.adminBaseUrl = adminBaseUrl.replace(/\/+$/, '');
    this.contentBaseUrl = contentBaseUrl.replace(/\/+$/, '');
    this.storageLayout = storageLayout;
    this.fetch = fetch;
    this.tokenProvider = tokenProvider || new DaTokenProvider({ loadTokenHelpers, nowSeconds });
    this.configMerger = configMerger || new DaConfigMerger({ storageLayout });
    this.retries = retries;
    this.backoffMs = backoffMs;
    this.mediaUploader = new DaMediaUploadAdapter({
      adminBaseUrl: this.adminBaseUrl,
      contentBaseUrl: this.contentBaseUrl,
      storageLayout,
    });
    this.uploadMediaPort = uploadMedia;
  }

  async fetchWithRetry(url, buildRequestInit, tokenSourceLabel = 'IMS token') {
    for (let attempt = 0; ; attempt += 1) {
      let response;
      let status = 0;
      try {
        response = await this.fetch(url, buildRequestInit());
        status = response?.status ?? 0;
      } catch {
        status = 0;
      }

      if (RETRYABLE_ADMIN_STATUSES.has(status) && attempt < this.retries) {
        await drainResponseBody(response);
        const waitMs = Math.min(MAX_BACKOFF_MS, this.backoffMs * (2 ** attempt));
        await delay(waitMs);
        continue;
      }

      if (status === HTTP_UNAUTHORIZED) {
        await drainResponseBody(response);
        throw new TokenExpiredError(
          `DA admin returned ${HTTP_UNAUTHORIZED} after ${attempt + 1} attempt(s). Refresh ${tokenSourceLabel} and retry.`,
        );
      }

      return response;
    }
  }

  async resolveBearerToken(options = {}) {
    return this.tokenProvider.resolveBearerToken(options);
  }

  buildUploadUrl(org, repo, targetPath) {
    const cleanPath = targetPath.startsWith('/') ? targetPath : `/${targetPath}`;
    return `${this.adminBaseUrl}/source/${org}/${repo}${cleanPath}`;
  }

  buildConfigUrl(org, repo) {
    return `${this.adminBaseUrl}/config/${org}/${repo}/`;
  }

  buildContentUrl(org, repo, targetPath) {
    const cleanPath = targetPath.startsWith('/') ? targetPath : `/${targetPath}`;
    return `${this.contentBaseUrl}/${org}/${repo}${cleanPath}`;
  }

  async putFormData(url, token, bodyContent, contentType, fileName, tokenSourceLabel) {
    const response = await this.fetchWithRetry(
      url,
      () => {
        const form = new FormData();
        const blob = new Blob([bodyContent], { type: contentType });
        form.append('data', blob, fileName);
        return {
          method: 'PUT',
          headers: { Authorization: `Bearer ${token}` },
          body: form,
        };
      },
      tokenSourceLabel,
    );
    await drainResponseBody(response);
    return {
      ok: Boolean(response?.ok),
      status: response?.status ?? 0,
    };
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
          ? this.buildContentUrl(org, repo, asset.targetPath)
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

    const uploadOptions = {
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
    };

    if (this.uploadMediaPort) {
      return this.uploadMediaPort(uploadOptions);
    }
    return this.mediaUploader.upload(uploadOptions);
  }

  async ensureEditorPathConfig({ org, repo, token, tokenSourceLabel }) {
    const targetEntry = this.configMerger.buildEditorPathEntry(org, repo);
    if (targetEntry === undefined) {
      return undefined;
    }

    const configUrl = this.buildConfigUrl(org, repo);
    const getResponse = await this.fetchWithRetry(
      configUrl,
      () => ({
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      }),
      tokenSourceLabel,
    );
    let existingConfig;
    if (getResponse && getResponse.status === HTTP_OK && typeof getResponse.json === 'function') {
      existingConfig = await getResponse.json();
    } else if (getResponse && getResponse.status !== HTTP_NOT_FOUND && !getResponse.ok) {
      await drainResponseBody(getResponse);
      return {
        ok: false,
        status: getResponse.status,
        url: configUrl,
        key: EDITOR_PATH_KEY,
        value: targetEntry,
      };
    } else {
      await drainResponseBody(getResponse);
    }

    const mergedConfig = this.configMerger.mergeEditorPathConfig(existingConfig, { org, repo });
    const postResponse = await this.fetchWithRetry(
      configUrl,
      () => {
        const form = new FormData();
        form.append('config', JSON.stringify(mergedConfig));
        return {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: form,
        };
      },
      tokenSourceLabel,
    );
    await drainResponseBody(postResponse);
    return {
      ok: Boolean(postResponse?.ok),
      status: postResponse?.status ?? 0,
      url: configUrl,
      key: EDITOR_PATH_KEY,
      value: targetEntry,
    };
  }

  async publish(plan, {
    org,
    repo,
    write = false,
    tokenEnv,
    tokenFile,
    assetUploadEntries = [],
  } = {}) {
    const editorPathEntry = org && repo ? this.configMerger.buildEditorPathEntry(org, repo) : undefined;
    const configPlan = editorPathEntry !== undefined
      ? {
        url: this.buildConfigUrl(org, repo),
        key: EDITOR_PATH_KEY,
        value: editorPathEntry,
      }
      : undefined;

    const plannedUploads = [
      ...(assetUploadEntries.length > 0
        ? assetUploadEntries
        : (plan.assets || []).map((asset) => {
          const contentUrl = org && repo
            ? this.buildContentUrl(org, repo, asset.targetPath)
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

    if (!write) {
      return {
        mode: PUBLISH_MODES.DRY_RUN,
        uploads: plannedUploads,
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
    const uploads = [...assetUploadEntries];
    const contentType = this.storageLayout.contentType || 'text/html';
    let failedCount = 0;

    for (const schema of plan.schemas || []) {
      const url = this.buildUploadUrl(org, repo, schema.targetPath);
      const outcome = await this.putFormData(url, token, schema.html, contentType, basename(schema.targetPath), via);
      if (!outcome.ok) {
        failedCount += 1;
      }
      uploads.push({
        kind: UPLOAD_KINDS.SCHEMA,
        schemaName: schema.schemaName,
        sourcePath: schema.sourcePath,
        targetPath: schema.targetPath,
        ok: outcome.ok,
        status: outcome.status,
      });
    }

    for (const documentEntry of plan.documents || []) {
      const url = this.buildUploadUrl(org, repo, documentEntry.targetPath);
      const outcome = await this.putFormData(
        url,
        token,
        documentEntry.html,
        contentType,
        basename(documentEntry.targetPath),
        via,
      );
      if (!outcome.ok) {
        failedCount += 1;
      }
      uploads.push({
        kind: UPLOAD_KINDS.DOCUMENT,
        schemaName: documentEntry.schemaName,
        sourcePath: documentEntry.sourcePath,
        targetPath: documentEntry.targetPath,
        ok: outcome.ok,
        status: outcome.status,
      });
    }

    const configUpdate = await this.ensureEditorPathConfig({ org, repo, token, tokenSourceLabel: via });
    if (configUpdate !== undefined && !configUpdate.ok) {
      failedCount += 1;
    }

    return {
      mode: PUBLISH_MODES.WRITE,
      uploads,
      unresolvedAssets: plan.unresolvedAssets || [],
      configUpdate,
      skipped: plan.skipped || [],
      failedCount,
    };
  }
}
