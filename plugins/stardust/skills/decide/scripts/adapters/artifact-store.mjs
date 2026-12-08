import { existsSync } from 'node:fs';
import {
  access,
  appendFile,
  mkdir,
  readFile,
  readdir,
  rename,
  stat,
  writeFile,
} from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

const DEFAULT_STARDUST_DIRECTORY = 'stardust';
const DEFAULT_WRITTEN_BY = 'stardust:decide';
const WORK_KEY_PREFIX = 'work/';
const DEFAULT_HTTP_TIMEOUT_MS = 15000;
const DEFAULT_HTTP_RETRIES = 3;
const DEFAULT_HTTP_BACKOFF_MS = 500;
const MAX_HTTP_BACKOFF_MS = 15000;
const RETRYABLE_HTTP_STATUSES = new Set([0, 408, 425, 429, 500, 502, 503, 504]);

let tempCounter = 0;

function defaultClock() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function delay(milliseconds) {
  if (milliseconds <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolvePromise) => {
    setTimeout(resolvePromise, milliseconds);
  });
}

async function drainResponse(response) {
  if (response && typeof response.arrayBuffer === 'function') {
    await response.arrayBuffer().catch(() => {});
  }
}

export function buildProvenance({
  writtenBy = DEFAULT_WRITTEN_BY,
  stage,
  readArtifacts = [],
  synthesizedInputs = [],
  clock = defaultClock,
} = {}) {
  const provenance = {
    writtenBy,
    writtenAt: clock(),
  };
  if (stage !== undefined) {
    provenance.stage = stage;
  }
  provenance.readArtifacts = [...readArtifacts];
  provenance.synthesizedInputs = [...synthesizedInputs];
  return provenance;
}

export function formatMarkdownProvenance(provenance) {
  const lines = [
    '<!-- stardust:provenance',
    `  writtenBy: ${provenance.writtenBy}`,
    `  writtenAt: ${provenance.writtenAt}`,
  ];
  if (provenance.stage !== undefined) {
    lines.push(`  stage: ${provenance.stage}`);
  }
  if (provenance.readArtifacts.length > 0) {
    lines.push('  readArtifacts:');
    for (const item of provenance.readArtifacts) {
      lines.push(`    - ${item}`);
    }
  } else {
    lines.push('  readArtifacts: []');
  }
  if (provenance.synthesizedInputs.length > 0) {
    lines.push('  synthesizedInputs:');
    for (const item of provenance.synthesizedInputs) {
      lines.push(`    - ${item}`);
    }
  } else {
    lines.push('  synthesizedInputs: []');
  }
  lines.push('-->');
  return `${lines.join('\n')}\n`;
}

function normalizeLogicalKey(key) {
  if (typeof key !== 'string' || key.trim() === '') {
    throw new Error('Invalid artifact key: expected a non-empty relative key');
  }
  if (isAbsolute(key)) {
    throw new Error(`Artifact key escapes write boundary: ${key}`);
  }
  const normalized = key.replaceAll('\\', '/').replace(/^\/+/, '');
  const segments = normalized.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw new Error(`Artifact key escapes write boundary: ${key}`);
  }
  return normalized;
}

function assertInsideBoundary(baseDirectory, relativePath, label) {
  const base = resolve(baseDirectory);
  const target = resolve(base, relativePath);
  const resolvedRelative = relative(base, target);
  if (
    resolvedRelative === ''
    || resolvedRelative.startsWith('..')
    || resolvedRelative.includes(`${sep}..${sep}`)
    || isAbsolute(resolvedRelative)
  ) {
    throw new Error(`Path escapes ${label} write boundary: ${relativePath}`);
  }
  return target;
}

async function writeFileAtomic(targetPath, content) {
  await mkdir(dirname(targetPath), { recursive: true });
  tempCounter += 1;
  const temporaryPath = `${targetPath}.tmp.${process.pid}.${tempCounter}`;
  await writeFile(temporaryPath, content);
  await rename(temporaryPath, targetPath);
  return targetPath;
}

async function fileExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readJsonFileIfPresent(filePath) {
  if (!(await fileExists(filePath))) {
    return undefined;
  }
  return JSON.parse(await readFile(filePath, 'utf8'));
}

async function readTextFileIfPresent(filePath) {
  if (!(await fileExists(filePath))) {
    return undefined;
  }
  return readFile(filePath, 'utf8');
}

export async function loadStardustContracts(fromUrl = import.meta.url) {
  const candidates = [
    '../../../stardust/scripts/contracts.mjs',
    '../../stardust/contracts.mjs',
  ].map((relativeCandidate) => new URL(relativeCandidate, fromUrl));
  const found = candidates.find((candidateUrl) => existsSync(candidateUrl));
  if (!found) {
    throw new Error(
      'stardust contracts.mjs not found (checked plugin layout and stardust/scripts/stardust/ copy)',
    );
  }
  return import(found.href);
}

export class LocalFsArtifactStore {
  constructor({
    projectRoot = process.cwd(),
    stardustDirectory = DEFAULT_STARDUST_DIRECTORY,
    clock = defaultClock,
  } = {}) {
    this.projectRoot = resolve(projectRoot);
    this.stardustRoot = resolve(this.projectRoot, stardustDirectory);
    this.decideRoot = join(this.stardustRoot, 'decide');
    this.workRoot = join(this.stardustRoot, '.work', 'decide');
    this.currentRoot = join(this.stardustRoot, 'current');
    this.clock = clock;
  }

  resolveStoragePath(logicalKey) {
    const key = normalizeLogicalKey(logicalKey);
    if (key.startsWith(WORK_KEY_PREFIX)) {
      const workRelative = key.slice(WORK_KEY_PREFIX.length);
      return assertInsideBoundary(this.workRoot, workRelative, 'stardust/.work/decide');
    }
    return assertInsideBoundary(this.decideRoot, key, 'stardust/decide');
  }

  materializePath(logicalKey) {
    return this.resolveStoragePath(logicalKey);
  }

  async exists(logicalKey) {
    return fileExists(this.resolveStoragePath(logicalKey));
  }

  async readText(logicalKey) {
    return readTextFileIfPresent(this.resolveStoragePath(logicalKey));
  }

  async readBuffer(logicalKey) {
    const targetPath = this.resolveStoragePath(logicalKey);
    if (!(await fileExists(targetPath))) {
      return undefined;
    }
    return readFile(targetPath);
  }

  async readJson(logicalKey) {
    return readJsonFileIfPresent(this.resolveStoragePath(logicalKey));
  }

  async writeJson(logicalKey, payload, provenanceOptions) {
    const targetPath = this.resolveStoragePath(logicalKey);
    const body = provenanceOptions !== undefined
      ? { _provenance: buildProvenance({ ...provenanceOptions, clock: this.clock }), ...payload }
      : payload;
    await writeFileAtomic(targetPath, `${JSON.stringify(body, undefined, 2)}\n`);
    return normalizeLogicalKey(logicalKey);
  }

  async writePureJson(logicalKey, payload) {
    return this.writeJson(logicalKey, payload, undefined);
  }

  async writeText(logicalKey, text, provenanceOptions) {
    const targetPath = this.resolveStoragePath(logicalKey);
    const normalizedText = text.endsWith('\n') ? text : `${text}\n`;
    const content = provenanceOptions !== undefined
      ? `${formatMarkdownProvenance(buildProvenance({ ...provenanceOptions, clock: this.clock }))}\n${normalizedText}`
      : normalizedText;
    await writeFileAtomic(targetPath, content);
    return normalizeLogicalKey(logicalKey);
  }

  async writeBuffer(logicalKey, buffer) {
    const targetPath = this.resolveStoragePath(logicalKey);
    await writeFileAtomic(targetPath, buffer);
    return normalizeLogicalKey(logicalKey);
  }

  async appendJsonl(logicalKey, entry) {
    const targetPath = this.resolveStoragePath(logicalKey);
    await mkdir(dirname(targetPath), { recursive: true });
    let prefix = '';
    if (await fileExists(targetPath)) {
      const existing = await readFile(targetPath, 'utf8');
      if (existing.length > 0 && !existing.endsWith('\n')) {
        prefix = '\n';
      }
    }
    await appendFile(targetPath, `${prefix}${JSON.stringify(entry)}\n`);
    return normalizeLogicalKey(logicalKey);
  }

  async readJsonl(logicalKey) {
    const raw = await this.readText(logicalKey);
    if (raw === undefined) {
      return [];
    }
    const entries = [];
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (trimmed !== '') {
        entries.push(JSON.parse(trimmed));
      }
    }
    return entries;
  }

  async list(prefix = '') {
    const normalizedPrefix = prefix ? normalizeLogicalKey(prefix) : '';
    const isWorkPrefix = normalizedPrefix === 'work' || normalizedPrefix.startsWith(WORK_KEY_PREFIX);
    const baseRoot = isWorkPrefix ? this.workRoot : this.decideRoot;
    const keyPrefix = isWorkPrefix ? WORK_KEY_PREFIX : '';
    if (!(await fileExists(baseRoot))) {
      return [];
    }
    const keys = [];
    const walk = async (directory) => {
      const entries = (await readdir(directory)).sort();
      for (const entryName of entries) {
        const fullPath = join(directory, entryName);
        const info = await stat(fullPath);
        if (info.isDirectory()) {
          await walk(fullPath);
        } else {
          const logicalKey = `${keyPrefix}${relative(baseRoot, fullPath).split(sep).join('/')}`;
          if (normalizedPrefix === '' || logicalKey.startsWith(normalizedPrefix)) {
            keys.push(logicalKey);
          }
        }
      }
    };
    await walk(baseRoot);
    return keys.sort();
  }

  async loadGeneratedArtifacts(manifest) {
    const schemasByType = new Map();
    const documentsByKey = new Map();

    for (const schemaEntry of manifest?.schemas || []) {
      const schema = await this.readJson(`schemas/${schemaEntry.typeName}.json`);
      if (schema !== undefined) {
        schemasByType.set(schemaEntry.typeName, schema);
      }
    }
    for (const documentEntry of manifest?.documents || []) {
      const document = await this.readJson(`content/${documentEntry.typeName}/${documentEntry.slug}.json`);
      const meta = await this.readJson(`content/${documentEntry.typeName}/${documentEntry.slug}.meta.json`);
      if (document !== undefined) {
        documentsByKey.set(`${documentEntry.typeName}/${documentEntry.slug}`, {
          document,
          meta: meta || {},
        });
      }
    }

    return { schemasByType, documentsByKey };
  }

  async readCapture() {
    const pagesDirectory = join(this.currentRoot, 'pages');
    const pages = [];
    if (await fileExists(pagesDirectory)) {
      const jsonFiles = (await readdir(pagesDirectory))
        .filter((fileName) => fileName.endsWith('.json'))
        .sort();
      for (const fileName of jsonFiles) {
        const slug = fileName.slice(0, -'.json'.length);
        const pageJsonPath = join(pagesDirectory, fileName);
        const pageHtmlPath = join(pagesDirectory, `${slug}.html`);
        const pageData = JSON.parse(await readFile(pageJsonPath, 'utf8'));
        const html = await readTextFileIfPresent(pageHtmlPath);
        pages.push({
          slug: pageData.slug || slug,
          url: pageData.finalUrl || pageData.url || `https://example.com/${slug}`,
          pageJsonPath: relative(this.projectRoot, pageJsonPath).split(sep).join('/'),
          pageHtmlPath: html !== undefined
            ? relative(this.projectRoot, pageHtmlPath).split(sep).join('/')
            : undefined,
          pageData,
          html,
        });
      }
    }
    return {
      pages,
      crawlLog: await readJsonFileIfPresent(join(this.currentRoot, '_crawl-log.json')),
      designContext: await readJsonFileIfPresent(join(this.currentRoot, 'design', 'context.json')),
      migration: await readJsonFileIfPresent(join(this.stardustRoot, 'migration.json')),
      state: await readJsonFileIfPresent(join(this.stardustRoot, 'state.json')),
      screenshotsDirectory: join(this.currentRoot, 'assets', 'screenshots'),
      mediaDirectory: join(this.currentRoot, 'assets', 'media'),
    };
  }
}

export class HttpArtifactStore {
  constructor({
    baseUrl,
    runId,
    token,
    fetch = globalThis.fetch,
    timeoutMs = DEFAULT_HTTP_TIMEOUT_MS,
    retries = DEFAULT_HTTP_RETRIES,
    backoffMs = DEFAULT_HTTP_BACKOFF_MS,
    clock = defaultClock,
  } = {}) {
    if (!baseUrl || !runId) {
      throw new Error('HttpArtifactStore requires both baseUrl and runId');
    }
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.runId = runId;
    this.token = token;
    this.fetch = fetch;
    this.timeoutMs = timeoutMs;
    this.retries = retries;
    this.backoffMs = backoffMs;
    this.clock = clock;
  }

  artifactUrl(logicalKey) {
    const key = normalizeLogicalKey(logicalKey);
    const encodedKey = key.split('/').map(encodeURIComponent).join('/');
    return `${this.baseUrl}/runs/${encodeURIComponent(this.runId)}/artifacts/${encodedKey}`;
  }

  buildHeaders(extraHeaders = {}) {
    const headers = { ...extraHeaders };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }
    return headers;
  }

  async requestWithRetry(url, buildOptions) {
    for (let attempt = 0; ; attempt += 1) {
      let response;
      let status = 0;
      try {
        response = await this.fetch(url, {
          ...buildOptions(),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        status = response?.status ?? 0;
      } catch {
        status = 0;
      }

      if (RETRYABLE_HTTP_STATUSES.has(status) && attempt < this.retries) {
        await drainResponse(response);
        const waitMs = Math.min(MAX_HTTP_BACKOFF_MS, this.backoffMs * (2 ** attempt));
        await delay(waitMs);
        continue;
      }

      return response;
    }
  }

  async exists(logicalKey) {
    const response = await this.requestWithRetry(this.artifactUrl(logicalKey), () => ({
      method: 'HEAD',
      headers: this.buildHeaders(),
    }));
    await drainResponse(response);
    if (response && response.status === 404) {
      return false;
    }
    if (response && response.ok) {
      return true;
    }
    throw new Error(`Artifact store HEAD failed for "${logicalKey}" (HTTP ${response?.status ?? 0})`);
  }

  async readText(logicalKey) {
    const response = await this.requestWithRetry(this.artifactUrl(logicalKey), () => ({
      method: 'GET',
      headers: this.buildHeaders(),
    }));
    if (response && response.status === 404) {
      await drainResponse(response);
      return undefined;
    }
    if (!response || !response.ok) {
      await drainResponse(response);
      throw new Error(`Artifact store GET failed for "${logicalKey}" (HTTP ${response?.status ?? 0})`);
    }
    return response.text();
  }

  async readBuffer(logicalKey) {
    const response = await this.requestWithRetry(this.artifactUrl(logicalKey), () => ({
      method: 'GET',
      headers: this.buildHeaders(),
    }));
    if (response && response.status === 404) {
      await drainResponse(response);
      return undefined;
    }
    if (!response || !response.ok) {
      await drainResponse(response);
      throw new Error(`Artifact store GET buffer failed for "${logicalKey}" (HTTP ${response?.status ?? 0})`);
    }
    return Buffer.from(await response.arrayBuffer());
  }

  async readJson(logicalKey) {
    const text = await this.readText(logicalKey);
    return text !== undefined ? JSON.parse(text) : undefined;
  }

  async writeJson(logicalKey, payload, provenanceOptions) {
    const key = normalizeLogicalKey(logicalKey);
    const body = provenanceOptions !== undefined
      ? { _provenance: buildProvenance({ ...provenanceOptions, clock: this.clock }), ...payload }
      : payload;
    const response = await this.requestWithRetry(this.artifactUrl(key), () => ({
      method: 'PUT',
      headers: this.buildHeaders({ 'content-type': 'application/json' }),
      body: `${JSON.stringify(body, undefined, 2)}\n`,
    }));
    await drainResponse(response);
    if (!response || !response.ok) {
      throw new Error(`Artifact store PUT failed for "${key}" (HTTP ${response?.status ?? 0})`);
    }
    return key;
  }

  async writePureJson(logicalKey, payload) {
    return this.writeJson(logicalKey, payload, undefined);
  }

  async writeText(logicalKey, text, provenanceOptions) {
    const key = normalizeLogicalKey(logicalKey);
    const normalizedText = text.endsWith('\n') ? text : `${text}\n`;
    const content = provenanceOptions !== undefined
      ? `${formatMarkdownProvenance(buildProvenance({ ...provenanceOptions, clock: this.clock }))}\n${normalizedText}`
      : normalizedText;
    const response = await this.requestWithRetry(this.artifactUrl(key), () => ({
      method: 'PUT',
      headers: this.buildHeaders({ 'content-type': 'text/markdown; charset=utf-8' }),
      body: content,
    }));
    await drainResponse(response);
    if (!response || !response.ok) {
      throw new Error(`Artifact store PUT text failed for "${key}" (HTTP ${response?.status ?? 0})`);
    }
    return key;
  }

  async writeBuffer(logicalKey, buffer) {
    const key = normalizeLogicalKey(logicalKey);
    const response = await this.requestWithRetry(this.artifactUrl(key), () => ({
      method: 'PUT',
      headers: this.buildHeaders({ 'content-type': 'application/octet-stream' }),
      body: buffer,
    }));
    await drainResponse(response);
    if (!response || !response.ok) {
      throw new Error(`Artifact store PUT buffer failed for "${key}" (HTTP ${response?.status ?? 0})`);
    }
    return key;
  }

  async appendJsonl(logicalKey, entry) {
    const key = normalizeLogicalKey(logicalKey);
    const response = await this.requestWithRetry(`${this.artifactUrl(key)}?append=1`, () => ({
      method: 'POST',
      headers: this.buildHeaders({ 'content-type': 'application/x-ndjson' }),
      body: `${JSON.stringify(entry)}\n`,
    }));
    await drainResponse(response);
    if (!response || !response.ok) {
      throw new Error(`Artifact store append failed for "${key}" (HTTP ${response?.status ?? 0})`);
    }
    return key;
  }

  async readJsonl(logicalKey) {
    const raw = await this.readText(logicalKey);
    if (raw === undefined) {
      return [];
    }
    return raw
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  }

  async list(prefix = '') {
    const query = prefix ? `?prefix=${encodeURIComponent(normalizeLogicalKey(prefix))}` : '';
    const url = `${this.baseUrl}/runs/${encodeURIComponent(this.runId)}/artifacts${query}`;
    const response = await this.requestWithRetry(url, () => ({
      method: 'GET',
      headers: this.buildHeaders(),
    }));
    if (!response || !response.ok) {
      await drainResponse(response);
      throw new Error(`Artifact store LIST failed (HTTP ${response?.status ?? 0})`);
    }
    const payload = await response.json();
    const keys = Array.isArray(payload) ? payload : (Array.isArray(payload?.keys) ? payload.keys : []);
    return [...keys].sort();
  }

  async loadGeneratedArtifacts(manifest) {
    const schemasByType = new Map();
    const documentsByKey = new Map();

    for (const schemaEntry of manifest?.schemas || []) {
      const schema = await this.readJson(`schemas/${schemaEntry.typeName}.json`);
      if (schema !== undefined) {
        schemasByType.set(schemaEntry.typeName, schema);
      }
    }
    for (const documentEntry of manifest?.documents || []) {
      const document = await this.readJson(`content/${documentEntry.typeName}/${documentEntry.slug}.json`);
      const meta = await this.readJson(`content/${documentEntry.typeName}/${documentEntry.slug}.meta.json`);
      if (document !== undefined) {
        documentsByKey.set(`${documentEntry.typeName}/${documentEntry.slug}`, {
          document,
          meta: meta || {},
        });
      }
    }

    return { schemasByType, documentsByKey };
  }

  async readCapture() {
    const url = `${this.baseUrl}/runs/${encodeURIComponent(this.runId)}/capture`;
    const response = await this.requestWithRetry(url, () => ({
      method: 'GET',
      headers: this.buildHeaders(),
    }));
    if (!response || !response.ok) {
      await drainResponse(response);
      throw new Error(`Artifact store capture GET failed (HTTP ${response?.status ?? 0})`);
    }
    return response.json();
  }
}

export function createArtifactStore(options = {}) {
  if (options.storeUrl) {
    return new HttpArtifactStore({
      baseUrl: options.storeUrl,
      runId: options.runId,
      token: options.token,
      fetch: options.fetch,
      timeoutMs: options.timeoutMs,
      retries: options.retries,
      backoffMs: options.backoffMs,
      clock: options.clock,
    });
  }
  return new LocalFsArtifactStore({
    projectRoot: options.projectRoot,
    stardustDirectory: options.stardustDirectory || options.stardustDir,
    clock: options.clock,
  });
}
