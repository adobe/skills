import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DaConfigMerger, DaSourcePublisher } from '../profiles/structured-content/adapters/da-publisher.mjs';

function buildSamplePlan() {
  return {
    schemas: [
      {
        typeName: 'event',
        daPath: '/.da/forms/schemas/event.html',
        html: '<main><div><pre><code>{}</code></pre></div></main>',
      },
    ],
    documents: [
      {
        typeName: 'event',
        slug: 'spring-workshop',
        daPath: '/structured-content/events/spring-workshop.html',
        html: '<main><div>Spring Workshop</div></main>',
        roundTripOk: true,
      },
    ],
    assets: [],
    skipped: [],
  };
}

describe('DaSourcePublisher', () => {
  it('makes zero HTTP requests when publishing in default dry-run mode', async () => {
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
    assert.equal(result.uploads[0].daPath, '/.da/forms/schemas/event.html');
    assert.equal(result.uploads[1].daPath, '/structured-content/events/spring-workshop.html');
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
    assert.deepEqual(
      result.uploads.find((entry) => entry.kind === 'document'),
      {
        kind: 'document',
        typeName: 'event',
        slug: 'spring-workshop',
        daPath: '/structured-content/events/spring-workshop.html',
        ok: true,
        status: 201,
      },
    );
    assert.equal(requests.length, 4);
    assert.equal(requests[0].url, 'https://admin.da.live/source/example-org/example-repo/.da/forms/schemas/event.html');
    assert.equal(requests[1].url, 'https://admin.da.live/source/example-org/example-repo/structured-content/events/spring-workshop.html');
    assert.equal(requests[2].url, 'https://admin.da.live/config/example-org/example-repo/');
    assert.equal(requests[2].method, 'GET');
    assert.equal(requests[3].url, 'https://admin.da.live/config/example-org/example-repo/');
    assert.equal(requests[3].method, 'POST');
    assert.equal(requests[0].method, 'PUT');
    assert.equal(requests[0].auth, 'Bearer test-bearer-token');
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
        { sourceSrc: 'https://broken.example.org/img/unreachable.jpg', daPath: '/media/structured-content/unreachable.jpg', sanitizedName: 'unreachable.jpg' },
        { sourceSrc: 'https://assets.example.org/img/working.jpg', daPath: '/media/structured-content/working.jpg', sanitizedName: 'working.jpg' },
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
            ['https://assets.example.org/img/working.jpg', 'https://content.da.live/example-org/example-repo/media/structured-content/working.jpg'],
          ]),
          failedBySource: new Map([
            ['https://broken.example.org/img/unreachable.jpg', 'fetch failed'],
          ]),
          entries: [
            { kind: 'asset', daPath: '/media/structured-content/unreachable.jpg', sourceSrc: 'https://broken.example.org/img/unreachable.jpg', ok: false, status: 'skipped-fetch-error', error: 'fetch failed' },
            { kind: 'asset', daPath: '/media/structured-content/working.jpg', sourceSrc: 'https://assets.example.org/img/working.jpg', contentUrl: 'https://content.da.live/example-org/example-repo/media/structured-content/working.jpg', ok: true, status: 200 },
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
    assert.equal(uploaderCalls[0].scope, 'structured-content');
    assert.equal(uploadOutcome.uploadedUrlBySource.size, 1);
    assert.equal(uploadOutcome.failedBySource.get('https://broken.example.org/img/unreachable.jpg'), 'fetch failed');
    assert.equal(result.mode, 'write');
    assert.equal(result.failedCount, 0);
    assert.equal(uploadedRequests.some((req) => req.url.endsWith('/.da/forms/schemas/event.html')), true);
    assert.equal(uploadedRequests.some((req) => req.url.endsWith('/structured-content/events/spring-workshop.html')), true);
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
      '/example-org/example-repo/structured-content=https://da.live/form#',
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
