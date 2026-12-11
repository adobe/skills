import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { PROFILE_NAME } from '../profiles/structured/constants.mjs';
import { DaSourcePublisher } from '../profiles/structured/adapters/da-publisher.mjs';
import { DaConfigMerger } from '../profiles/structured/adapters/helix5-transport.mjs';
import {
  Helix6Transport,
  Hlx6Detector,
  Hlx6MediaUploadAdapter,
} from '../profiles/structured/adapters/helix6-transport.mjs';
import { NativeDaLayout, PrefixedDaLayout } from '../profiles/structured/adapters/storage-layout.mjs';

function buildSamplePlan(layout = new PrefixedDaLayout()) {
  return {
    schemas: [
      {
        schemaName: 'event',
        sourcePath: 'stardust/decide/schemas/event.json',
        targetPath: layout.buildSchemaPath('event'),
        html: '<main><div><pre><code>{}</code></pre></div></main>',
      },
    ],
    documents: [
      {
        schemaName: 'event',
        sourcePath: 'stardust/decide/content/event/spring-workshop.json',
        targetPath: layout.buildDocumentPath('events', 'spring-workshop'),
        html: '<main><div>Spring Workshop</div></main>',
        roundTripOk: true,
      },
    ],
    assets: [],
    skipped: [],
  };
}

describe('DaSourcePublisher', () => {
  it('makes zero HTTP requests when publishing in default dry-run mode and omits ok/status and slug', async () => {
    let fetchCalled = false;
    const publisher = new DaSourcePublisher({
      fetch: async () => {
        fetchCalled = true;
        return { ok: true, status: 200 };
      },
      loadTokenHelpers: async () => ({
        daTokenSource: () => ({ tokenEnv: 'DA_TOKEN', via: 'DA_TOKEN' }),
        readDaToken: () => 'unused-in-dry-run',
        jwtExpiry: () => undefined,
      }),
    });

    const result = await publisher.publish(buildSamplePlan(), {
      org: 'example-org',
      repo: 'example-repo',
      write: false,
    });

    assert.equal(fetchCalled, false);
    assert.equal(result.mode, 'dry-run');
    assert.equal(result.uploads.length, 2);
    assert.deepEqual(result.uploads[0], {
      kind: 'schema',
      schemaName: 'event',
      sourcePath: 'stardust/decide/schemas/event.json',
      targetPath: '/.da/forms/schemas/event.html',
    });
    assert.deepEqual(result.uploads[1], {
      kind: 'document',
      schemaName: 'event',
      sourcePath: 'stardust/decide/content/event/spring-workshop.json',
      targetPath: `/${PROFILE_NAME}/events/spring-workshop.html`,
    });
  });

  it('sends PUT requests with Authorization Bearer header when write mode is enabled', async () => {
    const requests = [];
    const publisher = new DaSourcePublisher({
      adminBaseUrl: 'https://admin.da.live',
      fetch: async (url, init) => {
        requests.push({ url, method: init.method, auth: init.headers.Authorization });
        return { ok: true, status: 201, text: async () => '' };
      },
      loadTokenHelpers: async () => ({
        daTokenSource: () => ({ tokenEnv: 'DA_TOKEN', via: 'DA_TOKEN' }),
        readDaToken: () => 'test-bearer-token',
        jwtExpiry: () => Math.floor(Date.now() / 1000) + 3600,
      }),
    });

    const result = await publisher.publish(buildSamplePlan(), {
      org: 'example-org',
      repo: 'example-repo',
      write: true,
    });

    assert.equal(result.mode, 'write');
    assert.equal(result.failedCount, 0);
    assert.deepEqual(result.uploads[0], {
      kind: 'schema',
      schemaName: 'event',
      sourcePath: 'stardust/decide/schemas/event.json',
      targetPath: '/.da/forms/schemas/event.html',
      ok: true,
      status: 201,
    });
    assert.deepEqual(result.uploads[1], {
      kind: 'document',
      schemaName: 'event',
      sourcePath: 'stardust/decide/content/event/spring-workshop.json',
      targetPath: `/${PROFILE_NAME}/events/spring-workshop.html`,
      ok: true,
      status: 201,
    });
    assert.equal(requests.length, 4);
    assert.equal(requests[0].url, 'https://admin.da.live/source/example-org/example-repo/.da/forms/schemas/event.html');
    assert.equal(requests[1].url, `https://admin.da.live/source/example-org/example-repo/${PROFILE_NAME}/events/spring-workshop.html`);
    assert.equal(requests[2].url, 'https://admin.da.live/config/example-org/example-repo/');
    assert.equal(requests[2].method, 'GET');
    assert.equal(requests[3].url, 'https://admin.da.live/config/example-org/example-repo/');
    assert.equal(requests[3].method, 'POST');
    assert.equal(requests[0].method, 'PUT');
    assert.equal(requests[0].auth, 'Bearer test-bearer-token');
  });

  it('POSTs raw JSON and merges Helix 6 editor.path JSON config on api.aem.live when using NativeDaLayout', async () => {
    const requests = [];
    const layout = new NativeDaLayout();
    const nativePlan = {
      schemas: [
        {
          schemaName: 'event',
          sourcePath: 'stardust/decide/schemas/event.json',
          targetPath: layout.buildSchemaPath('event'),
          content: '{"type":"object","title":"Event"}\n',
          contentType: 'application/json',
        },
      ],
      documents: [
        {
          schemaName: 'event',
          sourcePath: 'stardust/decide/content/event/spring-workshop.json',
          targetPath: layout.buildDocumentPath('events', 'spring-workshop'),
          content: '{"metadata":{"schemaName":"event"},"data":{"title":"Spring Workshop"}}\n',
          contentType: 'application/json',
        },
      ],
      assets: [],
      skipped: [],
    };
    const publisher = new DaSourcePublisher({
      storageLayout: layout,
      transport: new Helix6Transport({
        aemApiBaseUrl: 'https://api.aem.live',
        storageLayout: layout,
        fetch: async (url, init) => {
          requests.push({
            url,
            method: init.method,
            headers: init.headers,
            body: init.body,
          });
          if (init.method === 'GET' && url.endsWith('/config/editor/da.json')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                data: [{ key: 'editor.path', value: '/example-org/example-repo/blog=https://da.live/other#' }],
                library: [{ title: 'Blocks' }],
              }),
            };
          }
          return { ok: true, status: 201, arrayBuffer: async () => new ArrayBuffer(0) };
        },
      }),
      loadTokenHelpers: async () => ({
        daTokenSource: () => ({ tokenEnv: 'DA_TOKEN', via: 'DA_TOKEN' }),
        readDaToken: () => 'test-bearer-token',
        jwtExpiry: () => Math.floor(Date.now() / 1000) + 3600,
      }),
    });

    const result = await publisher.publish(nativePlan, {
      org: 'example-org',
      repo: 'example-repo',
      write: true,
    });

    assert.equal(result.failedCount, 0);
    assert.equal(result.layout, 'native');
    assert.equal(result.configUpdate.ok, true);
    assert.equal(result.configUpdate.url, 'https://api.aem.live/example-org/sites/example-repo/config/editor/da.json');
    assert.equal(
      result.configUpdate.value,
      `/example-org/example-repo/${PROFILE_NAME}=https://da.live/form#`,
    );
    assert.equal(requests.length, 4);
    assert.equal(requests[0].method, 'POST');
    assert.equal(requests[0].url, 'https://api.aem.live/example-org/sites/example-repo/source/.da/forms/schemas/event.json');
    assert.equal(requests[0].headers['Content-Type'], 'application/json');
    assert.equal(requests[0].headers.Authorization, 'Bearer test-bearer-token');
    assert.equal(requests[0].headers['x-content-source-authorization'], 'Bearer test-bearer-token');
    assert.deepEqual(JSON.parse(requests[0].body), { type: 'object', title: 'Event' });
    assert.equal(requests[1].method, 'POST');
    assert.equal(requests[1].url, `https://api.aem.live/example-org/sites/example-repo/source/${PROFILE_NAME}/events/spring-workshop.json`);
    assert.equal(requests[1].headers['Content-Type'], 'application/json');
    assert.deepEqual(JSON.parse(requests[1].body), {
      metadata: { schemaName: 'event' },
      data: { title: 'Spring Workshop' },
    });
    assert.equal(requests[2].method, 'GET');
    assert.equal(requests[2].url, 'https://api.aem.live/example-org/sites/example-repo/config/editor/da.json');
    assert.equal(requests[3].method, 'POST');
    assert.equal(requests[3].url, 'https://api.aem.live/example-org/sites/example-repo/config/editor/da.json');
    assert.equal(requests[3].headers['Content-Type'], 'application/json');
    const savedConfig = JSON.parse(requests[3].body);
    assert.equal(savedConfig.data.length, 2);
    assert.equal(savedConfig.data[1].value, `/example-org/example-repo/${PROFILE_NAME}=https://da.live/form#`);
    assert.deepEqual(savedConfig.library, [{ title: 'Blocks' }]);
  });

  it('skips editor.path config mutation when NativeDaLayout is explicitly configured with empty contentRoot', async () => {
    const requests = [];
    const layout = new NativeDaLayout({ contentRoot: '' });
    const publisher = new DaSourcePublisher({
      storageLayout: layout,
      transport: new Helix6Transport({
        aemApiBaseUrl: 'https://api.aem.live',
        storageLayout: layout,
        fetch: async (url, init) => {
          requests.push({ url, method: init.method });
          return { ok: true, status: 201, arrayBuffer: async () => new ArrayBuffer(0) };
        },
      }),
      loadTokenHelpers: async () => ({
        daTokenSource: () => ({ tokenEnv: 'DA_TOKEN', via: 'DA_TOKEN' }),
        readDaToken: () => 'test-bearer-token',
        jwtExpiry: () => Math.floor(Date.now() / 1000) + 3600,
      }),
    });

    const result = await publisher.publish(
      {
        schemas: [],
        documents: [{
          schemaName: 'event',
          sourcePath: 'stardust/decide/content/event/spring-workshop.json',
          targetPath: layout.buildDocumentPath('events', 'spring-workshop'),
          content: '{"metadata":{"schemaName":"event"},"data":{"title":"Spring Workshop"}}\n',
          contentType: 'application/json',
        }],
        assets: [],
        skipped: [],
      },
      { org: 'example-org', repo: 'example-repo', write: true },
    );

    assert.equal(result.failedCount, 0);
    assert.equal(result.configUpdate, undefined);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, 'https://api.aem.live/example-org/sites/example-repo/source/events/spring-workshop.json');
  });

  it('rejects write mode before any HTTP call when the JWT token is expired', async () => {
    let fetchCalled = false;
    const publisher = new DaSourcePublisher({
      fetch: async () => {
        fetchCalled = true;
        return { ok: true, status: 200 };
      },
      loadTokenHelpers: async () => ({
        daTokenSource: () => ({ tokenEnv: 'DA_TOKEN', via: 'DA_TOKEN' }),
        readDaToken: () => 'expired.jwt.token',
        jwtExpiry: () => Math.floor(Date.now() / 1000) - 60,
      }),
    });

    await assert.rejects(
      () => publisher.publish(buildSamplePlan(), { org: 'example-org', repo: 'example-repo', write: true }),
      /expired/i,
    );
    assert.equal(fetchCalled, false);
  });

  it('delegates media uploads through the injected uploader port, records failures cleanly and uploads schemas, documents and config', async () => {
    const uploadedRequests = [];
    const uploaderCalls = [];
    const plan = {
      ...buildSamplePlan(),
      assets: [
        { sourceUrl: 'https://broken.example.org/img/unreachable.jpg', targetPath: `/media/${PROFILE_NAME}/unreachable.jpg`, sanitizedName: 'unreachable.jpg' },
        { sourceUrl: 'https://assets.example.org/img/working.jpg', targetPath: `/media/${PROFILE_NAME}/working.jpg`, sanitizedName: 'working.jpg' },
      ],
    };
    const publisher = new DaSourcePublisher({
      adminBaseUrl: 'https://admin.da.live',
      fetch: async (url, init) => {
        uploadedRequests.push({ method: init.method, url });
        if (init.method === 'GET' && url.includes('/config/')) {
          return { ok: false, status: 404, json: async () => ({}) };
        }
        return { ok: true, status: 201, text: async () => '' };
      },
      uploadMedia: async (options) => {
        uploaderCalls.push(options);
        return {
          uploadedUrlBySource: new Map([
            ['https://assets.example.org/img/working.jpg', `https://content.da.live/example-org/example-repo/media/${PROFILE_NAME}/working.jpg`],
          ]),
          failedBySource: new Map([
            ['https://broken.example.org/img/unreachable.jpg', 'fetch failed'],
          ]),
          entries: [
            { kind: 'asset', sourceUrl: 'https://broken.example.org/img/unreachable.jpg', targetPath: `/media/${PROFILE_NAME}/unreachable.jpg`, ok: false, status: 'skipped-fetch-error', error: 'fetch failed' },
            { kind: 'asset', sourceUrl: 'https://assets.example.org/img/working.jpg', targetPath: `/media/${PROFILE_NAME}/working.jpg`, contentUrl: `https://content.da.live/example-org/example-repo/media/${PROFILE_NAME}/working.jpg`, ok: true, status: 200 },
          ],
        };
      },
      loadTokenHelpers: async () => ({
        daTokenSource: () => ({ tokenEnv: 'DA_TOKEN', via: 'DA_TOKEN' }),
        readDaToken: () => 'test-bearer-token',
        jwtExpiry: () => Math.floor(Date.now() / 1000) + 3600,
      }),
    });

    const uploadOutcome = await publisher.uploadAssets(plan.assets, {
      org: 'example-org',
      repo: 'example-repo',
      write: true,
    });
    const result = await publisher.publish({ ...plan, assets: [] }, {
      org: 'example-org',
      repo: 'example-repo',
      write: true,
      assetUploadEntries: uploadOutcome.entries,
    });

    assert.equal(uploaderCalls.length, 1);
    assert.equal(uploaderCalls[0].scope, PROFILE_NAME);
    assert.equal(uploadOutcome.uploadedUrlBySource.size, 1);
    assert.equal(uploadOutcome.failedBySource.get('https://broken.example.org/img/unreachable.jpg'), 'fetch failed');
    assert.equal(result.mode, 'write');
    assert.equal(result.failedCount, 0);
    assert.equal(uploadedRequests.some((req) => req.url.endsWith('/.da/forms/schemas/event.html')), true);
    assert.equal(uploadedRequests.some((req) => req.url.endsWith(`/${PROFILE_NAME}/events/spring-workshop.html`)), true);
    assert.equal(uploadedRequests.some((req) => req.method === 'POST' && req.url.endsWith('/config/example-org/example-repo/')), true);
  });

  it('merges editor.path into existing multi-sheet DA config without overwriting existing tabs or rows', () => {
    const merger = new DaConfigMerger();
    const existing = {
      ':type': 'multi-sheet',
      ':version': 3,
      ':names': ['data', 'library'],
      data: {
        total: 1,
        offset: 0,
        limit: 1,
        data: [{ key: 'editor.path', value: '/example-org/example-repo/blog=https://da.live/other#' }],
      },
      library: {
        total: 1,
        offset: 0,
        limit: 1,
        data: [{ title: 'Blocks', path: 'https://content.da.live/example-org/example-repo/library/blocks.json' }],
      },
    };

    const merged = merger.mergeEditorPathConfig(existing, { org: 'example-org', repo: 'example-repo' });
    const mergedAgain = merger.mergeEditorPathConfig(merged, { org: 'example-org', repo: 'example-repo' });

    assert.equal(merged.data.data.length, 2);
    assert.equal(
      merged.data.data[1].value,
      `/example-org/example-repo/${PROFILE_NAME}=https://da.live/form#`,
    );
    assert.equal(merged.library.data.length, 1);
    assert.equal(mergedAgain.data.data.length, 2);
  });

  it('retries transient 429/5xx/401 responses and halts with TokenExpiredError when 401 persists', async () => {
    let transientCalls = 0;
    const retryingPublisher = new DaSourcePublisher({
      adminBaseUrl: 'https://admin.da.live',
      retries: 2,
      backoffMs: 0,
      fetch: async (url, init) => {
        if (init.method === 'PUT') {
          transientCalls += 1;
          if (transientCalls === 1) {
            return { ok: false, status: 429, arrayBuffer: async () => new ArrayBuffer(0) };
          }
        }
        if (init.method === 'GET' && url.includes('/config/')) {
          return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
        }
        return { ok: true, status: 201, arrayBuffer: async () => new ArrayBuffer(0) };
      },
      loadTokenHelpers: async () => ({
        daTokenSource: () => ({ tokenEnv: 'DA_TOKEN', via: 'DA_TOKEN' }),
        readDaToken: () => 'valid-token',
        jwtExpiry: () => Math.floor(Date.now() / 1000) + 3600,
      }),
    });

    const recovered = await retryingPublisher.publish(buildSamplePlan(), {
      org: 'example-org',
      repo: 'example-repo',
      write: true,
    });

    assert.equal(recovered.failedCount, 0);
    assert.equal(transientCalls, 3);

    const persistent401Publisher = new DaSourcePublisher({
      adminBaseUrl: 'https://admin.da.live',
      retries: 1,
      backoffMs: 0,
      fetch: async () => ({ ok: false, status: 401, arrayBuffer: async () => new ArrayBuffer(0) }),
      loadTokenHelpers: async () => ({
        daTokenSource: () => ({ tokenEnv: 'DA_TOKEN', via: 'DA_TOKEN' }),
        readDaToken: () => 'revoked-token',
        jwtExpiry: () => Math.floor(Date.now() / 1000) + 3600,
      }),
    });

    await assert.rejects(
      () => persistent401Publisher.publish(buildSamplePlan(), {
        org: 'example-org',
        repo: 'example-repo',
        write: true,
      }),
      (error) => error.exitCode === 3 && /401/.test(error.message),
    );
  });
});

describe('Hlx6Detector', () => {
  it('detects Helix 6 when admin.hlx.page/ping returns x-api-upgrade-available header', async () => {
    const requests = [];
    const detector = new Hlx6Detector({
      hlxBaseUrl: 'https://admin.hlx.page',
      fetch: async (url, init) => {
        requests.push({ url, headers: init.headers });
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'x-api-upgrade-available': 'true' }),
          arrayBuffer: async () => new ArrayBuffer(0),
        };
      },
    });

    const upgraded = await detector.isHlx6({ org: 'example-org', repo: 'example-repo', token: 'ims-tok' });

    assert.equal(upgraded, true);
    assert.equal(requests[0].url, 'https://admin.hlx.page/ping/example-org/example-repo');
    assert.equal(requests[0].headers.Authorization, 'Bearer ims-tok');
    assert.equal(requests[0].headers['x-content-source-authorization'], 'Bearer ims-tok');
  });

  it('returns false when x-api-upgrade-available is absent and throws TokenExpiredError on 401', async () => {
    const legacyDetector = new Hlx6Detector({
      fetch: async () => ({
        ok: true,
        status: 200,
        headers: new Headers(),
        arrayBuffer: async () => new ArrayBuffer(0),
      }),
    });
    const expiredDetector = new Hlx6Detector({
      fetch: async () => ({
        ok: false,
        status: 401,
        headers: new Headers(),
        arrayBuffer: async () => new ArrayBuffer(0),
      }),
    });

    const legacyResult = await legacyDetector.isHlx6({ org: 'example-org', repo: 'example-repo', token: 'ims-tok' });

    assert.equal(legacyResult, false);
    await assert.rejects(
      () => expiredDetector.isHlx6({ org: 'example-org', repo: 'example-repo', token: 'expired' }),
      (error) => error.exitCode === 3 && /401/.test(error.message),
    );
  });
});

describe('Hlx6MediaUploadAdapter', () => {
  it('uploads captured media via POST to api.aem.live /media, caches the returned uri and skips files over limit', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'decide-hlx6-media-'));
    try {
      const mediaDir = join(tempDir, 'media');
      const cachePath = join(tempDir, 'media-uploads.json');
      writeFileSync(join(tempDir, 'placeholder.txt'), 'init');
      const smallBytes = Buffer.from('small-jpeg-bytes');
      const hugeBytes = Buffer.alloc(1024, 1);
      const requests = [];
      const adapter = new Hlx6MediaUploadAdapter({
        aemApiBaseUrl: 'https://api.aem.live',
        maxMediaBytes: 512,
        fetch: async (url, init) => {
          requests.push({ url, method: init.method, headers: init.headers, bodyLength: init.body?.byteLength });
          if (init.method === 'GET' && url.endsWith('/small.jpg')) {
            return { ok: true, status: 200, arrayBuffer: async () => smallBytes };
          }
          if (init.method === 'GET' && url.endsWith('/huge.jpg')) {
            return { ok: true, status: 200, arrayBuffer: async () => hugeBytes };
          }
          return {
            ok: true,
            status: 201,
            json: async () => ({ uri: 'https://main--example-repo--example-org.aem.page/media_abc123.jpg' }),
          };
        },
      });

      const result = await adapter.upload({
        assets: [
          { sourceUrl: 'https://assets.example.org/small.jpg', sanitizedName: 'small.jpg', targetPath: `/media/${PROFILE_NAME}/small.jpg` },
          { sourceUrl: 'https://assets.example.org/huge.jpg', sanitizedName: 'huge.jpg', targetPath: `/media/${PROFILE_NAME}/huge.jpg` },
        ],
        org: 'example-org',
        repo: 'example-repo',
        token: 'ims-tok',
        uploadCachePath: cachePath,
        mediaDirectory: mediaDir,
      });

      const postRequest = requests.find((req) => req.method === 'POST');
      assert.equal(postRequest.url, `https://api.aem.live/example-org/sites/example-repo/media/${PROFILE_NAME}/small.jpg`);
      assert.equal(postRequest.headers['Content-Type'], 'image/jpeg');
      assert.equal(postRequest.headers['x-content-source-authorization'], 'Bearer ims-tok');
      assert.equal(
        result.uploadedUrlBySource.get('https://assets.example.org/small.jpg'),
        'https://main--example-repo--example-org.aem.page/media_abc123.jpg',
      );
      assert.equal(result.failedBySource.has('https://assets.example.org/huge.jpg'), true);
      assert.equal(result.entries[1].status, 'skipped-too-large');
      const savedCache = JSON.parse(readFileSync(cachePath, 'utf8'));
      assert.equal(
        savedCache[`hlx6:example-org/example-repo:/media/${PROFILE_NAME}/small.jpg`].url,
        'https://main--example-repo--example-org.aem.page/media_abc123.jpg',
      );
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
