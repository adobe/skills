import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PROFILE_NAME } from '../profiles/structured/constants.mjs';
import {
  Helix5HtmlConverter,
  Helix5Serializer,
  NativeJsonSerializer,
} from '../profiles/structured/adapters/da-serializer.mjs';
import { NativeDaLayout, PrefixedDaLayout } from '../profiles/structured/adapters/storage-layout.mjs';

describe('Helix5Serializer', () => {
  it('wraps schema JSON safely in a <pre><code> HTML block at /.da/forms/schemas/<name>.html', () => {
    const serializer = new Helix5Serializer();
    const schema = {
      title: 'Event & Talk <2026>',
      type: 'object',
    };

    const html = serializer.wrapSchemaAsHtml(schema);
    const path = serializer.buildSchemaPath('event');

    assert.equal(path, '/.da/forms/schemas/event.html');
    assert.match(html, /^<main><div><pre><code>/);
    assert.match(html, /Event &amp; Talk &lt;2026&gt;/);
    assert.match(html, /<\/code><\/pre><\/div><\/main>$/);
  });

  it('builds document paths via StorageLayout with schemaName and sourcePath and verifies round-trip', async () => {
    const serializer = new Helix5Serializer();
    const schema = { type: 'object', title: 'Event' };
    const document = {
      metadata: { title: 'Spring Workshop' },
      data: {
        title: 'Spring Workshop',
        cover: { src: '/media/ev1.jpg', alt: 'Workshop cover' },
      },
    };
    const fakeSdkAdapter = {
      toHtml: async () => '<main><div><p>Spring Workshop</p></div></main>',
      fromHtml: async () => structuredClone(document),
    };
    const manifest = {
      schemas: [
        { schemaName: 'event', pluralName: 'events', path: 'stardust/decide/schemas/event.json', valid: true },
        { schemaName: 'broken', pluralName: 'brokens', path: 'stardust/decide/schemas/broken.json', valid: false, errors: ['invalid schema'] },
      ],
      documents: [
        { schemaName: 'event', pluralName: 'events', documentName: 'spring-workshop', path: 'stardust/decide/content/event/spring-workshop.json', valid: true },
        { schemaName: 'event', pluralName: 'events', documentName: 'bad-item', path: 'stardust/decide/content/event/bad-item.json', valid: false, errors: ['missing title'] },
      ],
    };
    const schemasByType = new Map([['event', schema]]);
    const documentsByKey = new Map([['event/spring-workshop', { document, meta: {} }]]);

    const plan = await serializer.planPublish({
      manifest,
      schemasByType,
      documentsByKey,
      htmlConverter: fakeSdkAdapter,
    });

    assert.equal(plan.schemas.length, 1);
    assert.equal(plan.schemas[0].schemaName, 'event');
    assert.equal(plan.schemas[0].sourcePath, 'stardust/decide/schemas/event.json');
    assert.equal(plan.schemas[0].targetPath, '/.da/forms/schemas/event.html');
    assert.equal(plan.documents.length, 1);
    assert.equal(plan.documents[0].schemaName, 'event');
    assert.equal(plan.documents[0].sourcePath, 'stardust/decide/content/event/spring-workshop.json');
    assert.equal(plan.documents[0].targetPath, `/${PROFILE_NAME}/events/spring-workshop.html`);
    assert.equal('slug' in plan.documents[0], false);
    assert.equal(plan.documents[0].roundTripOk, true);
    assert.equal(plan.assets.length, 1);
    assert.equal(plan.assets[0].sourceUrl, '/media/ev1.jpg');
    assert.equal(plan.assets[0].targetPath, `/media/${PROFILE_NAME}/ev1.jpg`);
    assert.equal(plan.skipped.length, 2);
  });

  it('uses an injected StorageLayout such as a custom contentRoot or NativeDaLayout', () => {
    const customSerializer = new Helix5Serializer({
      storageLayout: new PrefixedDaLayout({ contentRoot: 'records', mediaScope: 'records' }),
    });
    const nativeSerializer = new Helix5Serializer({
      storageLayout: new NativeDaLayout(),
    });

    assert.equal(customSerializer.buildDocumentPath('events', 'launch'), '/records/events/launch.html');
    assert.equal(customSerializer.buildAssetPath('/media/hero.png'), '/media/records/hero.png');
    assert.equal(nativeSerializer.buildSchemaPath('event'), '/.da/forms/schemas/event.json');
    assert.equal(nativeSerializer.buildDocumentPath('events', 'launch'), `/${PROFILE_NAME}/events/launch.json`);
  });

  it('excludes a document from upload when HTML round-trip loses data parity', async () => {
    const serializer = new Helix5Serializer();
    const document = {
      metadata: { title: 'Spring Workshop' },
      data: { title: 'Spring Workshop', body: '<p>Formatted</p>' },
    };
    const brokenSdkAdapter = {
      toHtml: async () => '<main><div>Plain text</div></main>',
      fromHtml: async () => ({ metadata: { title: 'Spring Workshop' }, data: { title: 'Plain text' } }),
    };
    const plan = await serializer.planPublish({
      manifest: {
        schemas: [{ schemaName: 'event', pluralName: 'events', valid: true }],
        documents: [{ schemaName: 'event', pluralName: 'events', documentName: 'spring-workshop', valid: true }],
      },
      schemasByType: new Map([['event', { type: 'object', title: 'Event' }]]),
      documentsByKey: new Map([['event/spring-workshop', { document, meta: {} }]]),
      htmlConverter: brokenSdkAdapter,
    });

    assert.equal(plan.documents.length, 0);
    assert.equal(plan.skipped.some((item) => item.reason.includes('round-trip')), true);
  });

  it('passes round-trip when SDK prunes empty strings/arrays/objects and canonicalizes rich-text HTML', () => {
    const serializer = new Helix5Serializer();
    const original = {
      metadata: { schemaName: 'article', title: 'Guide' },
      data: {
        title: 'Guide',
        subtitle: '   ',
        tags: [],
        cover: { src: '/media/hero.jpg', alt: '' },
        body: '<p class="lead">Read  <a href="https://example.org/guide" class="link">the guide</a>.</p>\n<ul><li>One</li></ul>',
      },
    };
    const roundTripped = {
      metadata: { schemaName: 'article', title: 'Guide' },
      data: {
        title: 'Guide',
        cover: { src: '/media/hero.jpg' },
        body: '<p>Read <a href="https://example.org/guide">the guide</a>.</p><ul><li>One</li></ul>',
      },
    };

    const matches = serializer.verifyRoundTrip(original, roundTripped);

    assert.equal(matches, true);
  });

  it('accepts SDK rich-text canonicalization across whitespace, empty paragraphs, unwrapped spans, split marks and inline anchor spacing', () => {
    const serializer = new Helix5Serializer();
    const original = {
      metadata: { schemaName: 'news-article', title: 'Update' },
      data: {
        body: [
          '<p>Founded in 1999.  The team built tools for the world. </p>',
          '<p></p>',
          '<p>  </p>',
          '<p><span class="lead">Key <strong>line one<br>line two</strong></span></p>',
          '<p>Read<a href="https://example.org/report"> the report </a>today.</p>',
        ].join(''),
      },
    };
    const roundTripped = {
      metadata: { schemaName: 'news-article', title: 'Update' },
      data: {
        body: [
          '<p>Founded in 1999. The team built tools for the world.</p>',
          '<p>Key <strong>line one</strong><br><strong>line two</strong></p>',
          '<p>Read <a href="https://example.org/report">the report</a> today.</p>',
        ].join(''),
      },
    };

    const matches = serializer.verifyRoundTrip(original, roundTripped);

    assert.equal(matches, true);
  });

  it('rejects round-trip when rich-text loses text, alters a link href or degrades to plain text', () => {
    const serializer = new Helix5Serializer();
    const original = {
      metadata: { schemaName: 'news-article', title: 'Update' },
      data: {
        body: '<p>Intro paragraph.</p><p>Read <a href="https://example.org/report">the report</a>.</p>',
      },
    };

    const missingText = serializer.verifyRoundTrip(original, {
      metadata: original.metadata,
      data: { body: '<p>Read <a href="https://example.org/report">the report</a>.</p>' },
    });
    const alteredHref = serializer.verifyRoundTrip(original, {
      metadata: original.metadata,
      data: { body: '<p>Intro paragraph.</p><p>Read <a href="https://example.org/other">the report</a>.</p>' },
    });
    const degradedToPlainText = serializer.verifyRoundTrip(original, {
      metadata: original.metadata,
      data: { body: 'Intro paragraph. Read the report.' },
    });

    assert.equal(missingText, false);
    assert.equal(alteredHref, false);
    assert.equal(degradedToPlainText, false);
  });

  it('sanitizes asset stems to remove internal dots while preserving the single file extension and applies host rewrites', () => {
    const serializer = new Helix5Serializer();

    const targetPath = serializer.buildAssetPath('https://staging.example.org/media/Photo 2026.9.50.41.PNG?width=800');
    const rewritten = serializer.applyHostRewrites(
      'https://staging.example.org/media/hero.jpg',
      [{ from: 'staging.example.org', to: 'assets.example.org' }],
    );

    assert.equal(targetPath, `/media/${PROFILE_NAME}/photo-2026-9-50-41.png`);
    assert.equal(rewritten, 'https://assets.example.org/media/hero.jpg');
  });

  it('rewrites uploaded asset URLs to content.da.live before toHtml and strips unresolved assets and resulting empty sections', async () => {
    const serializer = new Helix5Serializer();
    const receivedDocuments = [];
    const schema = { type: 'object', title: 'Article' };
    const document = {
      metadata: { schemaName: 'article', title: 'Launch' },
      data: {
        title: 'Launch',
        cover: { src: 'https://assets.example.org/cover.9.50.jpg', alt: 'Cover' },
        broken: { src: 'https://broken.example.org/missing.jpg', alt: 'Missing' },
        sections: [
          { image: { src: 'https://broken.example.org/missing.jpg', alt: 'Only image' } },
          { text: '<p>Real section.</p>', image: { src: 'https://assets.example.org/cover.9.50.jpg', alt: 'Cover' } },
        ],
      },
    };
    const fakeSdkAdapter = {
      toHtml: async (_schema, rewrittenDocument) => {
        receivedDocuments.push(structuredClone(rewrittenDocument));
        return '<main><div>Launch</div></main>';
      },
      fromHtml: async () => structuredClone(receivedDocuments[receivedDocuments.length - 1]),
    };

    const plan = await serializer.planPublish({
      manifest: {
        schemas: [{ schemaName: 'article', pluralName: 'articles', valid: true }],
        documents: [{ schemaName: 'article', pluralName: 'articles', documentName: 'launch', valid: true }],
      },
      schemasByType: new Map([['article', schema]]),
      documentsByKey: new Map([['article/launch', { document, meta: {} }]]),
      htmlConverter: fakeSdkAdapter,
      uploadedUrlBySource: new Map([
        [
          'https://assets.example.org/cover.9.50.jpg',
          `https://content.da.live/example-org/example-repo/media/${PROFILE_NAME}/cover-9-50.jpg`,
        ],
      ]),
      unresolvedReasonBySource: new Map([
        ['https://broken.example.org/missing.jpg', 'HTTP 404'],
      ]),
    });

    assert.equal(plan.documents.length, 1);
    assert.equal(receivedDocuments.length, 1);
    const serializedData = receivedDocuments[0].data;
    assert.equal(
      serializedData.cover.src,
      `https://content.da.live/example-org/example-repo/media/${PROFILE_NAME}/cover-9-50.jpg`,
    );
    assert.equal('broken' in serializedData, false);
    assert.equal(serializedData.sections.length, 1);
    assert.equal(
      serializedData.sections[0].image.src,
      `https://content.da.live/example-org/example-repo/media/${PROFILE_NAME}/cover-9-50.jpg`,
    );
    assert.equal(plan.unresolvedAssets.length, 2);
    assert.equal(plan.unresolvedAssets[0].sourceUrl, 'https://broken.example.org/missing.jpg');
    assert.equal(plan.unresolvedAssets[0].reason, 'HTTP 404');
  });
});

describe('NativeJsonSerializer', () => {
  it('serializes schemas and documents as application/json at native DA paths without HTML conversion', async () => {
    const serializer = new NativeJsonSerializer();
    const schema = { type: 'object', title: 'Event' };
    const document = {
      metadata: { schemaName: 'event', title: 'Spring Workshop' },
      data: {
        title: 'Spring Workshop',
        cover: { src: 'https://assets.example.org/cover.jpg', alt: 'Cover' },
        missing: { src: 'https://broken.example.org/missing.jpg', alt: 'Missing' },
      },
    };
    const manifest = {
      schemas: [
        { schemaName: 'event', pluralName: 'events', path: 'stardust/decide/schemas/event.json', valid: true },
        { schemaName: 'broken', pluralName: 'brokens', path: 'stardust/decide/schemas/broken.json', valid: false, errors: ['invalid'] },
      ],
      documents: [
        { schemaName: 'event', pluralName: 'events', documentName: 'spring-workshop', path: 'stardust/decide/content/event/spring-workshop.json', valid: true },
      ],
    };

    const plan = await serializer.planPublish({
      manifest,
      schemasByType: new Map([['event', schema]]),
      documentsByKey: new Map([['event/spring-workshop', { document, meta: {} }]]),
      uploadedUrlBySource: new Map([
        [
          'https://assets.example.org/cover.jpg',
          `https://content.da.live/example-org/example-repo/media/${PROFILE_NAME}/cover.jpg`,
        ],
      ]),
      unresolvedReasonBySource: new Map([
        ['https://broken.example.org/missing.jpg', 'HTTP 404'],
      ]),
    });

    assert.equal(plan.schemas.length, 1);
    assert.equal(plan.schemas[0].targetPath, '/.da/forms/schemas/event.json');
    assert.equal(plan.schemas[0].contentType, 'application/json');
    assert.deepEqual(JSON.parse(plan.schemas[0].content), schema);
    assert.equal('html' in plan.schemas[0], false);
    assert.equal(plan.documents.length, 1);
    assert.equal(plan.documents[0].targetPath, `/${PROFILE_NAME}/events/spring-workshop.json`);
    assert.equal(plan.documents[0].contentType, 'application/json');
    assert.equal('html' in plan.documents[0], false);
    const parsedDoc = JSON.parse(plan.documents[0].content);
    assert.equal(
      parsedDoc.data.cover.src,
      `https://content.da.live/example-org/example-repo/media/${PROFILE_NAME}/cover.jpg`,
    );
    assert.equal('missing' in parsedDoc.data, false);
    assert.equal(plan.unresolvedAssets.length, 1);
    assert.equal(plan.skipped.length, 1);
  });

  it('collects deduplicated publish assets with host rewrites under native layout', () => {
    const serializer = new NativeJsonSerializer();
    const manifest = {
      schemas: [{ schemaName: 'event', pluralName: 'events', valid: true }],
      documents: [{ schemaName: 'event', pluralName: 'events', documentName: 'spring-workshop', valid: true }],
    };
    const schemasByType = new Map([['event', { type: 'object', title: 'Event' }]]);
    const documentsByKey = new Map([
      ['event/spring-workshop', {
        document: {
          metadata: { schemaName: 'event', title: 'Spring Workshop' },
          data: { cover: { src: 'https://staging.example.org/img/Photo 1.png', alt: 'Cover' } },
        },
        meta: {},
      }],
    ]);

    const assets = serializer.collectPublishAssets({
      manifest,
      schemasByType,
      documentsByKey,
      hostRewrites: [{ from: 'staging.example.org', to: 'assets.example.org' }],
    });

    assert.equal(assets.length, 1);
    assert.equal(assets[0].effectiveSourceUrl, 'https://assets.example.org/img/Photo 1.png');
    assert.equal(assets[0].targetPath, `/media/${PROFILE_NAME}/photo-1.png`);
  });
});

describe('Helix5HtmlConverter', () => {
  it('converts documents with compiled model and unwraps { html } and { json } envelopes', async () => {
    const calls = [];
    const schema = { type: 'object', title: 'Event' };
    const document = { metadata: { schemaName: 'event', title: 'Workshop' }, data: { title: 'Workshop' } };
    const converter = new Helix5HtmlConverter({
      loadSdk: async () => ({
        createEngine: ({ schema: receivedSchema }) => {
          calls.push(['createEngine', receivedSchema.title]);
          return { getState: () => ({ model: { compiled: true } }) };
        },
        convertJsonToHtml: ({ json, model }) => {
          calls.push(['convertJsonToHtml', model.compiled]);
          return { html: `<main><div>${json.data.title}</div></main>` };
        },
        convertHtmlToJson: ({ html }) => {
          calls.push(['convertHtmlToJson', html]);
          return { json: structuredClone(document) };
        },
      }),
    });

    const html = await converter.toHtml(schema, document);
    const roundTripped = await converter.fromHtml(html);

    assert.equal(html, '<main><div>Workshop</div></main>');
    assert.deepEqual(roundTripped, document);
    assert.equal(calls.some((call) => call[0] === 'createEngine'), true);
    assert.equal(calls.some((call) => call[0] === 'convertJsonToHtml' && call[1] === true), true);
  });

  it('throws descriptive errors on SDK error envelopes or missing @adobe/da-sc-sdk', async () => {
    const failingConverter = new Helix5HtmlConverter({
      loadSdk: async () => ({
        createEngine: () => ({ getState: () => ({ model: { compiled: true } }) }),
        convertJsonToHtml: () => ({ error: { message: 'rich text serialization failed' } }),
        convertHtmlToJson: () => ({ error: 'malformed document table' }),
      }),
    });
    const missingSdkConverter = new Helix5HtmlConverter({ loadSdk: async () => undefined });

    await assert.rejects(
      () => failingConverter.toHtml({ type: 'object' }, { metadata: { schemaName: 'event' }, data: {} }),
      /rich text serialization failed/,
    );
    await assert.rejects(() => failingConverter.fromHtml('<main></main>'), /malformed document table/);
    await assert.rejects(
      () => missingSdkConverter.toHtml({ type: 'object' }, { metadata: { schemaName: 'event' }, data: {} }),
      /@adobe\/da-sc-sdk/,
    );
  });
});
