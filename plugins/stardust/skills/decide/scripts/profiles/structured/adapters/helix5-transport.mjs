import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { loadStardustContracts } from '../../../adapters/artifact-store.mjs';
import { TOKEN_EXIT_CODE, TokenExpiredError } from './da-auth.mjs';
import { sanitizeSingleDotFilename } from './da-serializer.mjs';
import {
  DEFAULT_BACKOFF_MS,
  DEFAULT_RETRIES,
  HTTP_NOT_FOUND,
  HTTP_OK,
  discardResponseBody,
  fetchWithRetry,
} from './retry-fetch.mjs';
import { EDITOR_PATH_KEY, PrefixedDaLayout, appendEditorPathRow } from './storage-layout.mjs';

const DEFAULT_ADMIN_BASE = 'https://admin.da.live';
const DEFAULT_CONTENT_BASE = 'https://content.da.live';

const UPLOAD_KIND_ASSET = 'asset';
const ASSET_UPLOAD_STATUS = Object.freeze({
  CACHED: 'cached',
  SKIPPED_UPLOADER_MISSING: 'skipped-uploader-missing',
  SKIPPED_UNSUPPORTED: 'skipped-unsupported',
  SKIPPED_UPLOAD_ERROR: 'skipped-upload-error',
});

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
      const rows = appendEditorPathRow(targetSheet.data, targetPrefix, targetEntry);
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

    const rows = appendEditorPathRow(cloned.data, targetPrefix, targetEntry);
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
          kind: UPLOAD_KIND_ASSET,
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
          kind: UPLOAD_KIND_ASSET,
          sourceUrl: asset.sourceUrl,
          targetPath: asset.targetPath,
          contentUrl: lineOutcome.url,
          ok: true,
          status: HTTP_OK,
        });
      } else if (cachedEntry?.url) {
        uploadedUrlBySource.set(asset.sourceUrl, cachedEntry.url);
        entries.push({
          kind: UPLOAD_KIND_ASSET,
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
          kind: UPLOAD_KIND_ASSET,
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

export class Helix5Transport {
  constructor({
    adminBaseUrl = DEFAULT_ADMIN_BASE,
    contentBaseUrl = DEFAULT_CONTENT_BASE,
    storageLayout = new PrefixedDaLayout(),
    fetch = globalThis.fetch,
    configMerger,
    mediaUploader,
    uploadMedia,
    retries = DEFAULT_RETRIES,
    backoffMs = DEFAULT_BACKOFF_MS,
  } = {}) {
    this.adminBaseUrl = adminBaseUrl.replace(/\/+$/, '');
    this.contentBaseUrl = contentBaseUrl.replace(/\/+$/, '');
    this.storageLayout = storageLayout;
    this.fetch = fetch;
    this.configMerger = configMerger || new DaConfigMerger({ storageLayout });
    this.mediaUploader = mediaUploader || new DaMediaUploadAdapter({
      adminBaseUrl: this.adminBaseUrl,
      contentBaseUrl: this.contentBaseUrl,
      storageLayout,
    });
    this.uploadMediaPort = uploadMedia;
    this.retries = retries;
    this.backoffMs = backoffMs;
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

  async uploadAssets(uploadOptions) {
    if (this.uploadMediaPort) {
      return this.uploadMediaPort(uploadOptions);
    }
    return this.mediaUploader.upload(uploadOptions);
  }

  async uploadSource({ org, repo, targetPath, payload, contentType, token, tokenSourceLabel }) {
    const url = this.buildUploadUrl(org, repo, targetPath);
    const fileName = basename(targetPath);
    const response = await fetchWithRetry({
      fetch: this.fetch,
      url,
      retries: this.retries,
      backoffMs: this.backoffMs,
      serviceName: 'DA admin',
      tokenSourceLabel,
      buildRequestInit: () => {
        const form = new FormData();
        const blob = new Blob([payload], { type: contentType });
        form.append('data', blob, fileName);
        return {
          method: 'PUT',
          headers: { Authorization: `Bearer ${token}` },
          body: form,
        };
      },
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
      serviceName: 'DA admin',
      tokenSourceLabel,
      buildRequestInit: () => ({
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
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
      serviceName: 'DA admin',
      tokenSourceLabel,
      buildRequestInit: () => {
        const form = new FormData();
        form.append('config', JSON.stringify(mergedConfig));
        return {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: form,
        };
      },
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
