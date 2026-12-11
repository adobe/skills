import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { loadStardustContracts } from '../../../adapters/artifact-store.mjs';
import { DaTokenProvider, TOKEN_EXIT_CODE, TokenExpiredError } from './da-auth.mjs';
import { sanitizeSingleDotFilename } from './da-serializer.mjs';
import { PUBLISH_TRANSPORTS, PrefixedDaLayout } from './storage-layout.mjs';

export { TokenExpiredError };

const DEFAULT_ADMIN_BASE = 'https://admin.da.live';
const DEFAULT_CONTENT_BASE = 'https://content.da.live';
const DEFAULT_AEM_API_BASE = 'https://api.aem.live';
const DEFAULT_HLX_ADMIN_BASE = 'https://admin.hlx.page';
const EDITOR_PATH_KEY = 'editor.path';
const HLX6_UPGRADE_HEADER = 'x-api-upgrade-available';
export const HLX6_MAX_MEDIA_BYTES = 4_500_000;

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
  SKIPPED_TOO_LARGE: 'skipped-too-large',
  SKIPPED_UPLOAD_ERROR: 'skipped-upload-error',
});
const MEDIA_MIME_BY_EXTENSION = Object.freeze({
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.json': 'application/json',
  '.html': 'text/html',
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

function buildHlx6AuthHeaders(token, extraHeaders = {}) {
  const headers = { ...extraHeaders };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    headers['x-content-source-authorization'] = `Bearer ${token}`;
  }
  return headers;
}

function inferMediaMimeType(filePath) {
  const extension = extname(String(filePath || '').split(/[?#]/)[0]).toLowerCase();
  return MEDIA_MIME_BY_EXTENSION[extension] || 'application/octet-stream';
}

export class Hlx6Detector {
  constructor({
    hlxBaseUrl = DEFAULT_HLX_ADMIN_BASE,
    fetch = globalThis.fetch,
  } = {}) {
    this.hlxBaseUrl = hlxBaseUrl.replace(/\/+$/, '');
    this.fetch = fetch;
  }

  buildPingUrl(org, repo) {
    return `${this.hlxBaseUrl}/ping/${org}/${repo}`;
  }

  async isHlx6({ org, repo, token, tokenSourceLabel = 'IMS token' } = {}) {
    if (!org || !repo) {
      return false;
    }
    try {
      const response = await this.fetch(this.buildPingUrl(org, repo), {
        method: 'GET',
        headers: buildHlx6AuthHeaders(token),
      });
      if (!response) {
        return false;
      }
      if (response.status === HTTP_UNAUTHORIZED && token) {
        await drainResponseBody(response);
        throw new TokenExpiredError(
          `Helix ping returned ${HTTP_UNAUTHORIZED}. Refresh ${tokenSourceLabel} and retry.`,
        );
      }
      const headerValue = response.headers?.get?.(HLX6_UPGRADE_HEADER);
      await drainResponseBody(response);
      return headerValue !== null && headerValue !== undefined;
    } catch (error) {
      if (error instanceof TokenExpiredError) {
        throw error;
      }
      return false;
    }
  }
}

export class Hlx6MediaUploadAdapter {
  constructor({
    aemApiBaseUrl = DEFAULT_AEM_API_BASE,
    storageLayout = new PrefixedDaLayout(),
    fetch = globalThis.fetch,
    maxMediaBytes = HLX6_MAX_MEDIA_BYTES,
  } = {}) {
    this.aemApiBaseUrl = aemApiBaseUrl.replace(/\/+$/, '');
    this.storageLayout = storageLayout;
    this.fetch = fetch;
    this.maxMediaBytes = maxMediaBytes;
  }

  buildMediaUploadUrl(org, repo, targetPath) {
    const cleanPath = targetPath.startsWith('/') ? targetPath : `/${targetPath}`;
    const routePath = cleanPath.replace(/^\/media(?=\/)/i, '');
    return `${this.aemApiBaseUrl}/${org}/sites/${repo}/media${routePath}`;
  }

  async readAssetBytes(asset, mediaDirectory) {
    const sourceUrl = asset.effectiveSourceUrl || asset.sourceUrl;
    if (mediaDirectory) {
      const cleanBase = basename(String(sourceUrl).split(/[?#]/)[0]);
      const capturedPath = join(mediaDirectory, cleanBase);
      if (existsSync(capturedPath)) {
        return { bytes: readFileSync(capturedPath) };
      }
    }
    if (!/^https?:\/\//i.test(sourceUrl)) {
      return { error: 'captured media file not found locally' };
    }
    try {
      const response = await this.fetch(sourceUrl, { method: 'GET' });
      if (!response?.ok) {
        await drainResponseBody(response);
        return { error: `source media fetch failed (HTTP ${response?.status ?? 0})` };
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      return { bytes: buffer };
    } catch (error) {
      return { error: `source media fetch failed: ${error.message}` };
    }
  }

  async upload({
    assets,
    org,
    repo,
    token,
    tokenSourceLabel = 'IMS token',
    uploadCachePath,
    mediaDirectory,
  }) {
    const uploadedUrlBySource = new Map();
    const failedBySource = new Map();
    const entries = [];

    if (!assets || assets.length === 0) {
      return { uploadedUrlBySource, failedBySource, entries };
    }

    const uploadCache = uploadCachePath && existsSync(uploadCachePath)
      ? JSON.parse(readFileSync(uploadCachePath, 'utf8'))
      : {};
    let cacheUpdated = false;

    for (const asset of assets) {
      const cacheKey = `hlx6:${org}/${repo}:${asset.targetPath}`;
      const cachedEntry = uploadCache[cacheKey];
      if (cachedEntry?.url) {
        uploadedUrlBySource.set(asset.sourceUrl, cachedEntry.url);
        entries.push({
          kind: UPLOAD_KINDS.ASSET,
          sourceUrl: asset.sourceUrl,
          targetPath: asset.targetPath,
          contentUrl: cachedEntry.url,
          ok: true,
          status: ASSET_UPLOAD_STATUS.CACHED,
        });
        continue;
      }

      const loaded = await this.readAssetBytes(asset, mediaDirectory);
      if (loaded.bytes === undefined) {
        failedBySource.set(asset.sourceUrl, loaded.error);
        entries.push({
          kind: UPLOAD_KINDS.ASSET,
          sourceUrl: asset.sourceUrl,
          targetPath: asset.targetPath,
          ok: false,
          status: ASSET_UPLOAD_STATUS.SKIPPED_UPLOAD_ERROR,
          error: loaded.error,
        });
        continue;
      }

      if (loaded.bytes.byteLength > this.maxMediaBytes) {
        const reason = `asset size (${loaded.bytes.byteLength} bytes) exceeds Helix 6 ${this.maxMediaBytes} byte limit`;
        failedBySource.set(asset.sourceUrl, reason);
        entries.push({
          kind: UPLOAD_KINDS.ASSET,
          sourceUrl: asset.sourceUrl,
          targetPath: asset.targetPath,
          ok: false,
          status: ASSET_UPLOAD_STATUS.SKIPPED_TOO_LARGE,
          error: reason,
        });
        continue;
      }

      const uploadUrl = this.buildMediaUploadUrl(org, repo, asset.targetPath);
      const mimeType = inferMediaMimeType(asset.sanitizedName || asset.targetPath);
      const response = await this.fetch(uploadUrl, {
        method: 'POST',
        headers: buildHlx6AuthHeaders(token, { 'Content-Type': mimeType }),
        body: loaded.bytes,
      });

      if (response?.status === HTTP_UNAUTHORIZED) {
        await drainResponseBody(response);
        throw new TokenExpiredError(
          `Helix 6 media upload returned ${HTTP_UNAUTHORIZED}. Refresh ${tokenSourceLabel} and retry.`,
        );
      }

      if (!response?.ok) {
        await drainResponseBody(response);
        const reason = `Helix 6 media upload failed (HTTP ${response?.status ?? 0})`;
        failedBySource.set(asset.sourceUrl, reason);
        entries.push({
          kind: UPLOAD_KINDS.ASSET,
          sourceUrl: asset.sourceUrl,
          targetPath: asset.targetPath,
          ok: false,
          status: ASSET_UPLOAD_STATUS.SKIPPED_UPLOAD_ERROR,
          error: reason,
        });
        continue;
      }

      const body = typeof response.json === 'function' ? await response.json().catch(() => ({})) : {};
      const uploadedUri = body?.uri || body?.source?.contentUrl;
      if (!uploadedUri) {
        const reason = 'Helix 6 media upload response did not include a uri';
        failedBySource.set(asset.sourceUrl, reason);
        entries.push({
          kind: UPLOAD_KINDS.ASSET,
          sourceUrl: asset.sourceUrl,
          targetPath: asset.targetPath,
          ok: false,
          status: ASSET_UPLOAD_STATUS.SKIPPED_UPLOAD_ERROR,
          error: reason,
        });
        continue;
      }

      uploadedUrlBySource.set(asset.sourceUrl, uploadedUri);
      uploadCache[cacheKey] = { url: uploadedUri };
      cacheUpdated = true;
      entries.push({
        kind: UPLOAD_KINDS.ASSET,
        sourceUrl: asset.sourceUrl,
        targetPath: asset.targetPath,
        contentUrl: uploadedUri,
        ok: true,
        status: response.status,
      });
    }

    if (cacheUpdated && uploadCachePath) {
      mkdirSync(dirname(uploadCachePath), { recursive: true });
      writeFileSync(uploadCachePath, `${JSON.stringify(uploadCache, undefined, 2)}\n`);
    }

    return { uploadedUrlBySource, failedBySource, entries };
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
    aemApiBaseUrl = DEFAULT_AEM_API_BASE,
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
    this.aemApiBaseUrl = aemApiBaseUrl.replace(/\/+$/, '');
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
    this.hlx6MediaUploader = new Hlx6MediaUploadAdapter({
      aemApiBaseUrl: this.aemApiBaseUrl,
      storageLayout,
      fetch: this.fetch,
    });
    this.uploadMediaPort = uploadMedia;
  }

  isHlx6Transport() {
    return this.storageLayout.transport === PUBLISH_TRANSPORTS.HLX6_AEM_API;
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
    if (this.isHlx6Transport()) {
      return `${this.aemApiBaseUrl}/${org}/sites/${repo}/source${cleanPath}`;
    }
    return `${this.adminBaseUrl}/source/${org}/${repo}${cleanPath}`;
  }

  buildConfigUrl(org, repo) {
    return `${this.adminBaseUrl}/config/${org}/${repo}/`;
  }

  buildContentUrl(org, repo, targetPath) {
    const cleanPath = targetPath.startsWith('/') ? targetPath : `/${targetPath}`;
    if (this.isHlx6Transport()) {
      return `https://main--${repo}--${org}.aem.page${cleanPath}`;
    }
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

  async postRawSource(url, token, bodyContent, contentType, tokenSourceLabel) {
    const response = await this.fetchWithRetry(
      url,
      () => ({
        method: 'POST',
        headers: buildHlx6AuthHeaders(token, { 'Content-Type': contentType }),
        body: bodyContent,
      }),
      tokenSourceLabel,
    );
    await drainResponseBody(response);
    return {
      ok: Boolean(response?.ok),
      status: response?.status ?? 0,
    };
  }

  async uploadSourceEntry(url, token, bodyContent, contentType, fileName, tokenSourceLabel) {
    if (this.isHlx6Transport()) {
      return this.postRawSource(url, token, bodyContent, contentType, tokenSourceLabel);
    }
    return this.putFormData(url, token, bodyContent, contentType, fileName, tokenSourceLabel);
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
    if (this.isHlx6Transport()) {
      const { token, via } = await this.resolveBearerToken({ tokenEnv, tokenFile });
      return this.hlx6MediaUploader.upload({
        ...uploadOptions,
        token,
        tokenSourceLabel: via,
      });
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
        layout: this.storageLayout.name,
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
    const defaultContentType = this.storageLayout.contentType || 'text/html';
    let failedCount = 0;

    for (const schema of plan.schemas || []) {
      const url = this.buildUploadUrl(org, repo, schema.targetPath);
      const payload = schema.content ?? schema.body ?? schema.html;
      const contentType = schema.contentType || defaultContentType;
      const outcome = await this.uploadSourceEntry(
        url,
        token,
        payload,
        contentType,
        basename(schema.targetPath),
        via,
      );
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
      const payload = documentEntry.content ?? documentEntry.body ?? documentEntry.html;
      const contentType = documentEntry.contentType || defaultContentType;
      const outcome = await this.uploadSourceEntry(
        url,
        token,
        payload,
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
      layout: this.storageLayout.name,
      uploads,
      unresolvedAssets: plan.unresolvedAssets || [],
      configUpdate,
      skipped: plan.skipped || [],
      failedCount,
    };
  }
}
