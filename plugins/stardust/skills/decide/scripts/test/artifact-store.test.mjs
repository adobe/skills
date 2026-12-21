import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import {
  HttpArtifactStore,
  LocalFsArtifactStore,
  buildProvenance,
  createArtifactStore,
  formatMarkdownProvenance,
} from '../adapters/artifact-store.mjs';

const tempDirs = [];
const FIXED_TIME = '2026-12-08T10:00:00Z';

function makeTempProject() {
  const root = mkdtempSync(join(tmpdir(), 'decide-store-'));
  tempDirs.push(root);
  return root;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe('LocalFsArtifactStore', () => {
  it('writes JSON artifacts with _provenance as the first key and reads them back asynchronously', async () => {
    const projectRoot = makeTempProject();
    const store = createArtifactStore({ projectRoot, clock: () => FIXED_TIME });

    const key = await store.writeJson('facts.json', { pages: [] }, {
      stage: 'facts',
      readArtifacts: ['stardust/current/pages/home.json'],
    });
    const loaded = await store.readJson(key);

    assert.equal(store instanceof LocalFsArtifactStore, true);
    assert.equal(key, 'facts.json');
    assert.equal(Object.keys(loaded)[0], '_provenance');
    assert.equal(loaded._provenance.writtenBy, 'stardust:decide');
    assert.equal(loaded._provenance.writtenAt, FIXED_TIME);
    assert.equal(loaded._provenance.stage, 'facts');
    assert.deepEqual(loaded.pages, []);
  });

  it('writes pure JSON artifacts without _provenance for SDK schemas and documents', async () => {
    const projectRoot = makeTempProject();
    const store = createArtifactStore({ projectRoot, clock: () => FIXED_TIME });

    await store.writePureJson('schemas/article.json', { type: 'object', title: 'Article' });
    const parsed = await store.readJson('schemas/article.json');

    assert.equal('_provenance' in parsed, false);
    assert.equal(parsed.title, 'Article');
  });

  it('writes markdown text with provenance header, handles buffers, exists and list', async () => {
    const projectRoot = makeTempProject();
    const store = createArtifactStore({ projectRoot, clock: () => FIXED_TIME });

    await store.writeText('report.md', '# Decide report\n', { stage: 'check', readArtifacts: [] });
    await store.writeBuffer('work/crops/u1.png', Buffer.from([1, 2, 3]));
    const reportText = await store.readText('report.md');
    const cropBytes = await store.readBuffer('work/crops/u1.png');
    const existsReport = await store.exists('report.md');
    const missingExists = await store.exists('missing.json');
    const keys = await store.list();

    assert.equal(reportText.startsWith('<!-- stardust:provenance\n'), true);
    assert.deepEqual(cropBytes, Buffer.from([1, 2, 3]));
    assert.equal(existsReport, true);
    assert.equal(missingExists, false);
    assert.deepEqual(keys, ['report.md']);
  });

  it('returns undefined when reading a missing JSON artifact and empty array for missing JSONL', async () => {
    const projectRoot = makeTempProject();
    const store = createArtifactStore({ projectRoot });

    const missing = await store.readJson('missing.json');
    const entries = await store.readJsonl('work/usage.jsonl');

    assert.equal(missing, undefined);
    assert.deepEqual(entries, []);
  });

  it('rejects keys that traverse outside write boundaries or use absolute paths', async () => {
    const projectRoot = makeTempProject();
    const store = createArtifactStore({ projectRoot });

    await assert.rejects(
      () => store.writeJson('../state.json', { bad: true }, { stage: 'facts' }),
      /write boundary/,
    );
    await assert.rejects(
      () => store.writeText('/tmp/escape.txt', 'nope'),
      /write boundary/,
    );
  });

  it('appends and reads JSONL entries under work/', async () => {
    const projectRoot = makeTempProject();
    const store = createArtifactStore({ projectRoot, clock: () => FIXED_TIME });
    await store.appendJsonl('work/usage.jsonl', { answerer: 'lead', costUsd: 0.12, durationMs: 1200 });
    await store.appendJsonl('work/usage.jsonl', { answerer: 'evaluator', costUsd: 0.08, durationMs: 800 });

    const entries = await store.readJsonl('work/usage.jsonl');

    assert.equal(entries.length, 2);
    assert.equal(entries[0].answerer, 'lead');
    assert.equal(entries[1].costUsd, 0.08);
  });

  it('loads captured page JSON and optional sibling HTML from stardust/current/pages', async () => {
    const projectRoot = makeTempProject();
    const pagesDir = join(projectRoot, 'stardust', 'current', 'pages');
    mkdirSync(pagesDir, { recursive: true });
    writeFileSync(
      join(pagesDir, 'events.json'),
      JSON.stringify({ slug: 'events', url: 'https://example.com/events', title: 'Events' }),
    );
    writeFileSync(join(pagesDir, 'events.html'), '<main><h1>Events</h1></main>');
    const store = createArtifactStore({ projectRoot });

    const capture = await store.readCapture();

    assert.equal(capture.pages.length, 1);
    assert.equal(capture.pages[0].slug, 'events');
    assert.equal(capture.pages[0].html, '<main><h1>Events</h1></main>');
    assert.equal(existsSync(join(projectRoot, 'stardust', 'current', 'pages', 'events.json')), true);
  });

  it('formats provenance objects and markdown comments cleanly', () => {
    const provenance = buildProvenance({ stage: 'record', clock: () => FIXED_TIME });

    const header = formatMarkdownProvenance(provenance);

    assert.equal(provenance.writtenBy, 'stardust:decide');
    assert.equal(header.includes('writtenAt: 2026-12-08T10:00:00Z'), true);
    assert.equal(typeof readFileSync, 'function');
  });
});

describe('HttpArtifactStore', () => {
  it('supports async PUT, GET, HEAD, LIST, 404 -> undefined and retries transient 503 responses', async () => {
    const storage = new Map();
    let getAttempts = 0;
    const fakeFetch = async (url, init) => {
      assert.equal(init.headers.Authorization, 'Bearer secret-token');
      assert.equal(init.signal instanceof AbortSignal, true);
      if (init.method === 'PUT') {
        storage.set(url, init.body);
        return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(0) };
      }
      if (init.method === 'HEAD') {
        return { ok: storage.has(url), status: storage.has(url) ? 200 : 404, arrayBuffer: async () => new ArrayBuffer(0) };
      }
      if (init.method === 'GET' && url.includes('/artifacts?')) {
        return { ok: true, status: 200, json: async () => ({ keys: ['facts.json'] }) };
      }
      if (init.method === 'GET') {
        getAttempts += 1;
        if (getAttempts === 1) {
          return { ok: false, status: 503, arrayBuffer: async () => new ArrayBuffer(0) };
        }
        if (!storage.has(url)) {
          return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
        }
        return { ok: true, status: 200, text: async () => String(storage.get(url)) };
      }
      return { ok: false, status: 405, arrayBuffer: async () => new ArrayBuffer(0) };
    };

    const store = createArtifactStore({
      storeUrl: 'https://artifacts.example.org',
      runId: 'run-42',
      token: 'secret-token',
      fetch: fakeFetch,
      backoffMs: 0,
      clock: () => FIXED_TIME,
    });

    await store.writeJson('facts.json', { units: [] }, { stage: 'facts' });
    const loaded = await store.readJson('facts.json');
    const missing = await store.readJson('missing.json');
    const hasFacts = await store.exists('facts.json');
    const keys = await store.list('facts');

    assert.equal(store instanceof HttpArtifactStore, true);
    assert.deepEqual(loaded.units, []);
    assert.equal(loaded._provenance.writtenAt, FIXED_TIME);
    assert.equal(missing, undefined);
    assert.equal(hasFacts, true);
    assert.deepEqual(keys, ['facts.json']);
  });
});
