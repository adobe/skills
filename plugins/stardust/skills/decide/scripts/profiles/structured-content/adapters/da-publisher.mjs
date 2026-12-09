import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { loadStardustContracts } from '../../../adapters/artifact-store.mjs';
import { sanitizeSingleDotFilename } from './da-serializer.mjs';

const DEFAULT_ADMIN_BASE = 'https://admin.da.live';
const DEFAULT_CONTENT_BASE = 'https://content.da.live';
const DEFAULT_MEDIA_SCOPE = 'structured-content';
const FORM_EDITOR_URL = 'https://da.live/form#';
const TOKEN_EXIT_CODE = 3;
const DEFAULT_RETRIES = 3;
const DEFAULT_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 15000;
const RETRYABLE_ADMIN_STATUSES = new Set([0, 401, 408, 425, 429, 500, 502, 503, 504]);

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

async function defaultLoadTokenHelpers() {
  const contracts = await loadStardustContracts();
  return {
    daTokenSource: contracts.daTokenSource,
    readDaToken: contracts.readDaToken,
    jwtExpiry: contracts.jwtExpiry,
  };
}

export class TokenExpiredError extends Error {
  constructor(message) {
    super(message);
    this.exitCode = TOKEN_EXIT_CODE;
  }
}

export class DaConfigMerger {
  buildEditorPathEntry(org, repo) {
    return `/${org}/${repo}/structured-content=${FORM_EDITOR_URL}`;
  }

  mergeEditorPathConfig(existingConfig, { org, repo }) {
    const targetEntry = this.buildEditorPathEntry(org, repo);
    const targetPrefix = `/${org}/${repo}/structured-content=`;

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
        data: [{ key: 'editor.path', value: targetEntry }],
      };
    }

    if (cloned[':type'] === 'multi-sheet') {
      const sheetName = cloned.data ? 'data' : (cloned[':names']?.[0] || 'data');
      const targetSheet = cloned[sheetName] || { total: 0, offset: 0, limit: 0, data: [] };
      const rows = Array.isArray(targetSheet.data) ? [...targetSheet.data] : [];
      const alreadyPresent = rows.some(
        (row) => String(row?.key || '').trim() === 'editor.path'
          && String(row?.value || '').includes(targetPrefix),
      );
      if (!alreadyPresent) {
        rows.push({ key: 'editor.path', value: targetEntry });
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
      (row) => String(row?.key || '').trim() === 'editor.path'
        && String(row?.value || '').includes(targetPrefix),
    );
    if (!alreadyPresent) {
      rows.push({ key: 'editor.path', value: targetEntry });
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
    resolveSiblingScript,
    runProcess = spawnSync,
  } = {}) {
    this.adminBaseUrl = adminBaseUrl.replace(/\/+$/, '');
    this.contentBaseUrl = contentBaseUrl.replace(/\/+$/, '');
    this.resolveSiblingScript = resolveSiblingScript || (async () => {
      const contracts = await loadStardustContracts();
      return contracts.siblingPath('deploy', 'da-media-upload.mjs') || undefined;
    });
    this.runProcess = runProcess;
  }

  buildManifestEntries(assets, { mediaDirectory, workDirectory }) {
    const cacheDirectory = workDirectory ? join(workDirectory, 'media-cache') : 'stardust/.work/decide/media-cache';
    return assets.map((asset) => {
      const sanitizedName = asset.sanitizedName || sanitizeSingleDotFilename(asset.effectiveSourceUrl || asset.sourceSrc);
      const sourceUrl = asset.effectiveSourceUrl || asset.sourceSrc;
      let localFile = join(cacheDirectory, sanitizedName);
      if (mediaDirectory) {
        const cleanBase = basename(String(sourceUrl).split(/[?#]/)[0]);
        const capturedCandidate = join(mediaDirectory, cleanBase);
        if (existsSync(capturedCandidate)) {
          localFile = capturedCandidate;
        }
      }
      return {
        sourceSrc: asset.sourceSrc,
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
    scope = DEFAULT_MEDIA_SCOPE,
    manifestPath,
    ledgerPath,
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
        failedBySource.set(asset.sourceSrc, 'deploy/scripts/da-media-upload.mjs not found');
        entries.push({
          kind: 'asset',
          daPath: asset.daPath,
          sourceSrc: asset.sourceSrc,
          ok: false,
          status: 'skipped-uploader-missing',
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
      '--ledger', ledgerPath,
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

    const ledger = existsSync(ledgerPath)
      ? JSON.parse(readFileSync(ledgerPath, 'utf8'))
      : {};
    const statusByFile = this.parseUploaderOutput(result.stdout || '');

    for (let index = 0; index < assets.length; index += 1) {
      const asset = assets[index];
      const entry = prepared[index].manifestEntry;
      const ledgerKey = `media/${scope}/${entry.name}`;
      const lineOutcome = statusByFile.get(entry.file);
      const ledgerEntry = ledger[ledgerKey];

      if (lineOutcome?.kind === 'OK' && lineOutcome.url) {
        uploadedUrlBySource.set(asset.sourceSrc, lineOutcome.url);
        entries.push({
          kind: 'asset',
          daPath: asset.daPath,
          sourceSrc: asset.sourceSrc,
          contentUrl: lineOutcome.url,
          ok: true,
          status: 200,
        });
      } else if (ledgerEntry?.url) {
        uploadedUrlBySource.set(asset.sourceSrc, ledgerEntry.url);
        entries.push({
          kind: 'asset',
          daPath: asset.daPath,
          sourceSrc: asset.sourceSrc,
          contentUrl: ledgerEntry.url,
          ok: true,
          status: 'ledger-cached',
        });
      } else {
        const reason = lineOutcome?.detail || `media upload failed (exit ${result.status ?? 1})`;
        failedBySource.set(asset.sourceSrc, reason);
        entries.push({
          kind: 'asset',
          daPath: asset.daPath,
          sourceSrc: asset.sourceSrc,
          ok: false,
          status: lineOutcome?.kind === 'SKIP' ? 'skipped-unsupported' : 'skipped-upload-error',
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
    fetch = globalThis.fetch,
    loadTokenHelpers = defaultLoadTokenHelpers,
    nowSeconds = () => Math.floor(Date.now() / 1000),
    uploadMedia,
    configMerger = new DaConfigMerger(),
    retries = DEFAULT_RETRIES,
    backoffMs = DEFAULT_BACKOFF_MS,
  } = {}) {
    this.adminBaseUrl = adminBaseUrl.replace(/\/+$/, '');
    this.contentBaseUrl = contentBaseUrl.replace(/\/+$/, '');
    this.fetch = fetch;
    this.loadTokenHelpers = loadTokenHelpers;
    this.nowSeconds = nowSeconds;
    this.configMerger = configMerger;
    this.retries = retries;
    this.backoffMs = backoffMs;
    this.mediaUploader = new DaMediaUploadAdapter({ adminBaseUrl: this.adminBaseUrl, contentBaseUrl: this.contentBaseUrl });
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

      if (status === 401) {
        await drainResponseBody(response);
        throw new TokenExpiredError(
          `DA admin returned 401 after ${attempt + 1} attempt(s); refresh ${tokenSourceLabel} and retry`,
        );
      }

      return response;
    }
  }

  async resolveBearerToken({ tokenEnv, tokenFile } = {}) {
    const helpers = await this.loadTokenHelpers();
    const source = helpers.daTokenSource({ tokenEnv, tokenFile });
    const token = helpers.readDaToken(source);
    if (!token) {
      throw new Error(`IMS token not set in ${source.via}`);
    }
    const expiry = helpers.jwtExpiry(token);
    if (expiry !== null && expiry !== undefined && expiry <= this.nowSeconds()) {
      throw new TokenExpiredError(`IMS token from ${source.via} is expired; refresh it and retry`);
    }
    return { token, via: source.via };
  }

  buildUploadUrl(org, repo, daPath) {
    const cleanPath = daPath.startsWith('/') ? daPath : `/${daPath}`;
    return `${this.adminBaseUrl}/source/${org}/${repo}${cleanPath}`;
  }

  buildConfigUrl(org, repo) {
    return `${this.adminBaseUrl}/config/${org}/${repo}/`;
  }

  buildContentUrl(org, repo, daPath) {
    const cleanPath = daPath.startsWith('/') ? daPath : `/${daPath}`;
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
    ledgerPath,
    mediaDirectory,
    workDirectory,
    tokenEnv,
    tokenFile,
  } = {}) {
    if (!write) {
      const uploadedUrlBySource = new Map();
      const entries = (assets || []).map((asset) => {
        const plannedUrl = org && repo
          ? this.buildContentUrl(org, repo, asset.daPath)
          : undefined;
        if (plannedUrl) {
          uploadedUrlBySource.set(asset.sourceSrc, plannedUrl);
        }
        return {
          kind: 'asset',
          daPath: asset.daPath,
          sourceSrc: asset.sourceSrc,
          effectiveSourceUrl: asset.effectiveSourceUrl || asset.sourceSrc,
          plannedContentUrl: plannedUrl,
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
      scope: DEFAULT_MEDIA_SCOPE,
      manifestPath,
      ledgerPath,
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
    if (getResponse && getResponse.status === 200 && typeof getResponse.json === 'function') {
      existingConfig = await getResponse.json();
    } else if (getResponse && getResponse.status !== 404 && !getResponse.ok) {
      await drainResponseBody(getResponse);
      return {
        ok: false,
        status: getResponse.status,
        url: configUrl,
        key: 'editor.path',
        value: this.configMerger.buildEditorPathEntry(org, repo),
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
      key: 'editor.path',
      value: this.configMerger.buildEditorPathEntry(org, repo),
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
    const configPlan = org && repo
      ? {
        url: this.buildConfigUrl(org, repo),
        key: 'editor.path',
        value: this.configMerger.buildEditorPathEntry(org, repo),
      }
      : undefined;

    const plannedUploads = [
      ...(assetUploadEntries.length > 0
        ? assetUploadEntries
        : (plan.assets || []).map((asset) => ({ kind: 'asset', daPath: asset.daPath, sourceSrc: asset.sourceSrc }))),
      ...(plan.schemas || []).map((schema) => ({ kind: 'schema', daPath: schema.daPath, typeName: schema.typeName })),
      ...(plan.documents || []).map((documentEntry) => ({
        kind: 'document',
        daPath: documentEntry.daPath,
        typeName: documentEntry.typeName,
        slug: documentEntry.slug,
      })),
    ];

    if (!write) {
      return {
        mode: 'dry-run',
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
    let failedCount = 0;

    for (const schema of plan.schemas || []) {
      const url = this.buildUploadUrl(org, repo, schema.daPath);
      const outcome = await this.putFormData(url, token, schema.html, 'text/html', basename(schema.daPath), via);
      if (!outcome.ok) {
        failedCount += 1;
      }
      uploads.push({ kind: 'schema', daPath: schema.daPath, ok: outcome.ok, status: outcome.status });
    }

    for (const documentEntry of plan.documents || []) {
      const url = this.buildUploadUrl(org, repo, documentEntry.daPath);
      const outcome = await this.putFormData(url, token, documentEntry.html, 'text/html', basename(documentEntry.daPath), via);
      if (!outcome.ok) {
        failedCount += 1;
      }
      uploads.push({
        kind: 'document',
        typeName: documentEntry.typeName,
        slug: documentEntry.slug,
        daPath: documentEntry.daPath,
        ok: outcome.ok,
        status: outcome.status,
      });
    }

    const configUpdate = await this.ensureEditorPathConfig({ org, repo, token, tokenSourceLabel: via });
    if (!configUpdate.ok) {
      failedCount += 1;
    }

    return {
      mode: 'write',
      uploads,
      unresolvedAssets: plan.unresolvedAssets || [],
      configUpdate,
      skipped: plan.skipped || [],
      failedCount,
    };
  }
}
