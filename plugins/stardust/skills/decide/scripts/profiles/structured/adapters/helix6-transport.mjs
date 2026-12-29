import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { TokenExpiredError } from './da-auth.mjs';
import {
  DEFAULT_BACKOFF_MS,
  DEFAULT_RETRIES,
  HTTP_NOT_FOUND,
  HTTP_OK,
  HTTP_UNAUTHORIZED,
  discardResponseBody,
  fetchWithRetry,
} from './retry-fetch.mjs';
import { EDITOR_PATH_KEY, NativeDaLayout, appendEditorPathRow } from './storage-layout.mjs';

const DEFAULT_AEM_API_BASE = 'https://api.aem.live';
const DEFAULT_HLX_ADMIN_BASE = 'https://admin.hlx.page';
const HLX6_UPGRADE_HEADER = 'x-api-upgrade-available';
export const HLX6_MAX_MEDIA_BYTES = 4_500_000;

const UPLOAD_KIND_ASSET = 'asset';
const ASSET_UPLOAD_STATUS = Object.freeze({
  CACHED: 'cached',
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
        await discardResponseBody(response);
        throw new TokenExpiredError(
          `Helix ping returned ${HTTP_UNAUTHORIZED}. Refresh ${tokenSourceLabel} and retry.`,
        );
      }
      const headerValue = response.headers?.get?.(HLX6_UPGRADE_HEADER);
      await discardResponseBody(response);
      return headerValue !== null && headerValue !== undefined;
    } catch (error) {
      if (error instanceof TokenExpiredError) {
        throw error;
      }
      return false;
    }
  }
}

export class Hlx6ConfigMerger {
  constructor({ storageLayout = new NativeDaLayout() } = {}) {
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

    const cloned = existingConfig && typeof existingConfig === 'object'
      ? structuredClone(existingConfig)
      : {};
    return {
      ...cloned,
      data: appendEditorPathRow(cloned.data, targetPrefix, targetEntry),
    };
  }
}

export class Hlx6MediaUploadAdapter {
  constructor({
    aemApiBaseUrl = DEFAULT_AEM_API_BASE,
    fetch = globalThis.fetch,
    maxMediaBytes = HLX6_MAX_MEDIA_BYTES,
    retries = DEFAULT_RETRIES,
    backoffMs = DEFAULT_BACKOFF_MS,
  } = {}) {
    this.aemApiBaseUrl = aemApiBaseUrl.replace(/\/+$/, '');
    this.fetch = fetch;
    this.maxMediaBytes = maxMediaBytes;
    this.retries = retries;
    this.backoffMs = backoffMs;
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
        await discardResponseBody(response);
        return { error: `source media fetch failed (HTTP ${response?.status ?? 0})` };
      }
      return { bytes: Buffer.from(await response.arrayBuffer()) };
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
          kind: UPLOAD_KIND_ASSET,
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
          kind: UPLOAD_KIND_ASSET,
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
          kind: UPLOAD_KIND_ASSET,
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
      const response = await fetchWithRetry({
        fetch: this.fetch,
        url: uploadUrl,
        retries: this.retries,
        backoffMs: this.backoffMs,
        serviceName: 'Helix 6 media upload',
        tokenSourceLabel,
        buildRequestInit: () => ({
          method: 'POST',
          headers: buildHlx6AuthHeaders(token, { 'Content-Type': mimeType }),
          body: loaded.bytes,
        }),
      });

      if (!response?.ok) {
        await discardResponseBody(response);
        const reason = `Helix 6 media upload failed (HTTP ${response?.status ?? 0})`;
        failedBySource.set(asset.sourceUrl, reason);
        entries.push({
          kind: UPLOAD_KIND_ASSET,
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
          kind: UPLOAD_KIND_ASSET,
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
        kind: UPLOAD_KIND_ASSET,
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

export class Helix6Transport {
  constructor({
    aemApiBaseUrl = DEFAULT_AEM_API_BASE,
    storageLayout = new NativeDaLayout(),
    fetch = globalThis.fetch,
    configMerger,
    mediaUploader,
    uploadMedia,
    retries = DEFAULT_RETRIES,
    backoffMs = DEFAULT_BACKOFF_MS,
  } = {}) {
    this.aemApiBaseUrl = aemApiBaseUrl.replace(/\/+$/, '');
    this.storageLayout = storageLayout;
    this.fetch = fetch;
    this.configMerger = configMerger || new Hlx6ConfigMerger({ storageLayout });
    this.mediaUploader = mediaUploader || new Hlx6MediaUploadAdapter({
      aemApiBaseUrl: this.aemApiBaseUrl,
      fetch: this.fetch,
      retries,
      backoffMs,
    });
    this.uploadMediaPort = uploadMedia;
    this.retries = retries;
    this.backoffMs = backoffMs;
  }

  buildUploadUrl(org, repo, targetPath) {
    const cleanPath = targetPath.startsWith('/') ? targetPath : `/${targetPath}`;
    return `${this.aemApiBaseUrl}/${org}/sites/${repo}/source${cleanPath}`;
  }

  buildConfigUrl(org, repo) {
    return `${this.aemApiBaseUrl}/${org}/sites/${repo}/config/editor/da.json`;
  }

  buildContentUrl(org, repo, targetPath) {
    const cleanPath = targetPath.startsWith('/') ? targetPath : `/${targetPath}`;
    return `https://main--${repo}--${org}.aem.page${cleanPath}`;
  }

  async uploadAssets(uploadOptions) {
    if (this.uploadMediaPort) {
      return this.uploadMediaPort(uploadOptions);
    }
    if (!uploadOptions.assets || uploadOptions.assets.length === 0) {
      return { uploadedUrlBySource: new Map(), failedBySource: new Map(), entries: [] };
    }
    let token = uploadOptions.token;
    let tokenSourceLabel = uploadOptions.tokenSourceLabel;
    if (token === undefined && typeof uploadOptions.resolveToken === 'function') {
      const resolved = await uploadOptions.resolveToken();
      token = resolved.token;
      tokenSourceLabel = resolved.via;
    }
    return this.mediaUploader.upload({
      ...uploadOptions,
      token,
      tokenSourceLabel,
    });
  }

  async uploadSource({ org, repo, targetPath, payload, contentType, token, tokenSourceLabel }) {
    const url = this.buildUploadUrl(org, repo, targetPath);
    const response = await fetchWithRetry({
      fetch: this.fetch,
      url,
      retries: this.retries,
      backoffMs: this.backoffMs,
      serviceName: 'AEM API',
      tokenSourceLabel,
      buildRequestInit: () => ({
        method: 'POST',
        headers: buildHlx6AuthHeaders(token, { 'Content-Type': contentType }),
        body: payload,
      }),
    });
    await discardResponseBody(response);
    return {
      ok: Boolean(response?.ok),
      status: response?.status ?? 0,
    };
  }

  async ensureEditorPathConfig({ org, repo, token, tokenSourceLabel }) {
    const targetEntry = this.configMerger.buildEditorPathEntry(org, repo);
    if (targetEntry === undefined) {
      return undefined;
    }

    const configUrl = this.buildConfigUrl(org, repo);
    const getResponse = await fetchWithRetry({
      fetch: this.fetch,
      url: configUrl,
      retries: this.retries,
      backoffMs: this.backoffMs,
      serviceName: 'AEM API',
      tokenSourceLabel,
      buildRequestInit: () => ({
        method: 'GET',
        headers: buildHlx6AuthHeaders(token),
      }),
    });

    let existingConfig;
    if (getResponse && getResponse.status === HTTP_OK && typeof getResponse.json === 'function') {
      existingConfig = await getResponse.json();
    } else if (getResponse && getResponse.status !== HTTP_NOT_FOUND && !getResponse.ok) {
      await discardResponseBody(getResponse);
      return {
        ok: false,
        status: getResponse.status,
        url: configUrl,
        key: EDITOR_PATH_KEY,
        value: targetEntry,
      };
    } else {
      await discardResponseBody(getResponse);
    }

    const mergedConfig = this.configMerger.mergeEditorPathConfig(existingConfig, { org, repo });
    const postResponse = await fetchWithRetry({
      fetch: this.fetch,
      url: configUrl,
      retries: this.retries,
      backoffMs: this.backoffMs,
      serviceName: 'AEM API',
      tokenSourceLabel,
      buildRequestInit: () => ({
        method: 'POST',
        headers: buildHlx6AuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify(mergedConfig),
      }),
    });
    await discardResponseBody(postResponse);
    return {
      ok: Boolean(postResponse?.ok),
      status: postResponse?.status ?? 0,
      url: configUrl,
      key: EDITOR_PATH_KEY,
      value: targetEntry,
    };
  }
}
