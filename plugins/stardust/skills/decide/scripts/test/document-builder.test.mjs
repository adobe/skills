import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DocumentBuilder,
  SHARED_FILE_REF,
  SHARED_IMAGE_REF,
  SHARED_METADATA_REF,
} from '../profiles/structured/document-builder.mjs';

function buildSampleCandidateInput() {
  return {
    candidateId: 'cand-events',
    naming: {
      singular: 'event',
      plural: 'events',
      title: 'Event',
      schemaOrgType: 'Event',
    },
    fields: [
      { slotId: 'heading', key: 'title', title: 'Title', kind: 'string', required: true },
      { slotId: 'date', key: 'event-date', title: 'Event Date', kind: 'date', required: true },
      { slotId: 'image', key: 'cover-image', title: 'Cover Image', kind: 'image', required: false },
      { slotId: 'file', key: 'syllabus', title: 'Syllabus', kind: 'file', required: false },
      {
        slotId: 'author',
        key: 'organizer',
        title: 'Organizer',
        kind: 'relation-name',
        relationTarget: 'organization',
        required: false,
      },
    ],
    items: [
      {
        documentName: 'spring-workshop',
        sourcePageSlug: 'events__spring',
        sourcePageUrl: 'https://example.org/events/spring',
        unitIds: ['events:u1', 'events__spring:u1'],
        slotValues: {
          heading: { value: 'Spring Workshop', domPath: 'main > h1', evidenceId: 'ev-1' },
          date: { value: '2026-04-10', domPath: 'main > time', evidenceId: 'ev-2' },
          image: { src: '/media/ev1.jpg', alt: 'Spring workshop', domPath: 'main > img', evidenceId: 'ev-3' },
          file: { src: '/files/syllabus.pdf', value: 'Download syllabus', domPath: 'main > a', evidenceId: 'ev-4' },
          author: { value: 'Open Standards Group', domPath: 'main > p.org', evidenceId: 'ev-5' },
        },
      },
    ],
  };
}

describe('DocumentBuilder', () => {
  it('builds a pure SDK 2020-12 Document Schema with shared metadata, image and file refs and no _provenance', () => {
    const builder = new DocumentBuilder();
    const input = buildSampleCandidateInput();

    const built = builder.buildTypeBundle(input);

    const schema = built.primaryType.schema;
    assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
    assert.equal(schema.type, 'object');
    assert.equal(schema.additionalProperties, false);
    assert.equal('_provenance' in schema, false);
    assert.deepEqual(schema.required, ['metadata', 'data']);
    assert.equal(schema.properties.metadata.$ref, SHARED_METADATA_REF);
    assert.equal(schema.properties.data.properties['cover-image'].$ref, SHARED_IMAGE_REF);
    assert.deepEqual(Object.keys(schema.properties.data.properties['cover-image']).sort(), ['$ref', 'title']);
    assert.equal(schema.properties.data.properties.syllabus.$ref, SHARED_FILE_REF);
    assert.equal(schema.properties.data.properties['event-date'].format, 'date');
    assert.equal(schema.properties.data.properties.organizer.type, 'string');
    assert.deepEqual(schema.properties.data.required, ['title', 'event-date']);
  });

  it('builds pure { metadata, data } item documents and stores provenance and relations in sidecar meta', () => {
    const builder = new DocumentBuilder();
    const input = buildSampleCandidateInput();

    const built = builder.buildTypeBundle(input);

    assert.equal(built.primaryType.documents.length, 1);
    const entry = built.primaryType.documents[0];
    assert.equal('_provenance' in entry.document, false);
    assert.equal(entry.document.metadata.schemaName, 'event');
    assert.equal(entry.document.metadata.title, 'Spring Workshop');
    assert.equal(entry.document.data.title, 'Spring Workshop');
    assert.deepEqual(entry.document.data['cover-image'], { src: '/media/ev1.jpg', alt: 'Spring workshop' });
    assert.deepEqual(entry.document.data.syllabus, { src: '/files/syllabus.pdf' });
    assert.equal(entry.document.data.organizer, 'Open Standards Group');
    assert.equal(entry.meta.sourcePageSlug, 'events__spring');
    assert.equal(entry.meta.relations.length, 1);
    assert.equal(entry.meta.relations[0].fieldKey, 'organizer');
    assert.equal(entry.meta.relations[0].targetType, 'organization');
  });

  it('splits a nested multi-field list with more than 8 entries into a standalone structured type', () => {
    const builder = new DocumentBuilder();
    const nineSessions = Array.from({ length: 9 }, (_, index) => ({
      title: `Session ${index + 1}`,
      speaker: `Speaker ${index + 1}`,
    }));
    const input = {
      candidateId: 'cand-conference',
      naming: { singular: 'conference', plural: 'conferences', title: 'Conference' },
      fields: [
        { slotId: 'heading', key: 'title', title: 'Title', kind: 'string', required: true },
        {
          slotId: 'sessions',
          key: 'sessions',
          title: 'Sessions',
          kind: 'object-list',
          itemTypeSingular: 'session',
          itemTypePlural: 'sessions',
          itemTitle: 'Session',
          itemFields: [
            { key: 'title', title: 'Title', kind: 'string', required: true },
            { key: 'speaker', title: 'Speaker', kind: 'string', required: true },
          ],
          required: false,
        },
      ],
      items: [
        {
          documentName: 'annual-summit',
          sourcePageSlug: 'summit',
          sourcePageUrl: 'https://example.org/summit',
          unitIds: ['summit:u1'],
          slotValues: {
            heading: { value: 'Annual Summit', domPath: 'main > h1', evidenceId: 'ev-1' },
            sessions: { value: nineSessions, domPath: 'main > ul.sessions', evidenceId: 'ev-2' },
          },
        },
      ],
    };

    const built = builder.buildTypeBundle(input);

    assert.equal(built.splitTypes.length, 1);
    assert.equal(built.splitTypes[0].schemaName, 'session');
    assert.equal(built.splitTypes[0].documents.length, 9);
    assert.equal('sessions' in built.primaryType.schema.properties.data.properties, false);
    assert.equal(built.relations.some((relation) => relation.targetType === 'session'), true);
  });

  it('records missing required values on items without inventing fake data', () => {
    const builder = new DocumentBuilder();
    const input = buildSampleCandidateInput();
    delete input.items[0].slotValues.date;

    const built = builder.buildTypeBundle(input);

    const entry = built.primaryType.documents[0];
    assert.equal('event-date' in entry.document.data, false);
    assert.deepEqual(entry.meta.missingRequiredFields, ['event-date']);
  });

  it('derives documentName, sourcePageSlug and sourcePageUrl from the page-detail unit rather than a listing card', () => {
    const builder = new DocumentBuilder();
    const candidateMeasures = {
      items: [
        { itemIndex: 1, unitIds: ['home:u1', 'events__spring-workshop:u1'], pageSlugs: ['home', 'events__spring-workshop'] },
      ],
    };
    const unitById = new Map([
      [
        'home:u1',
        {
          unitId: 'home:u1',
          kind: 'repeated-item',
          pageSlug: 'home',
          pageUrl: 'https://example.org/',
          slots: [{ slotId: 'heading', role: 'heading', value: 'Short Card Title' }],
        },
      ],
      [
        'events__spring-workshop:u1',
        {
          unitId: 'events__spring-workshop:u1',
          kind: 'page-detail',
          pageSlug: 'events__spring-workshop',
          pageUrl: 'https://example.org/events/spring-workshop/',
          slots: [
            { slotId: 'heading', role: 'heading', value: 'Spring Workshop Full Title' },
            { slotId: 'body', role: 'body', value: 'Full description', rawHtml: '<p>Full description</p>' },
          ],
        },
      ],
    ]);

    const items = builder.extractCandidateItems(candidateMeasures, unitById);

    assert.equal(items.length, 1);
    assert.equal(items[0].documentName, 'spring-workshop');
    assert.equal(items[0].sourcePageSlug, 'events__spring-workshop');
    assert.equal(items[0].sourcePageUrl, 'https://example.org/events/spring-workshop/');
    assert.equal(items[0].slotValues.heading.value, 'Spring Workshop Full Title');
  });

  it('strips trailing .html and .htm extensions when deriving documentName from detail URLs', () => {
    const builder = new DocumentBuilder();
    const candidateMeasures = {
      items: [
        { itemIndex: 1, unitIds: ['trips__coastal-camp:u1'], pageSlugs: ['trips__coastal-camp'] },
        { itemIndex: 2, unitIds: ['trips__ridge-hike:u1'], pageSlugs: ['trips__ridge-hike'] },
        { itemIndex: 3, unitIds: ['guides__learn-html:u1'], pageSlugs: ['guides__learn-html'] },
      ],
    };
    const unitById = new Map([
      [
        'trips__coastal-camp:u1',
        {
          unitId: 'trips__coastal-camp:u1',
          kind: 'page-detail',
          pageSlug: 'us-en-trips-coastal-camp-html',
          pageUrl: 'https://example.org/us/en/trips/coastal-camp.html',
          slots: [{ slotId: 'heading', role: 'heading', value: 'Coastal Camp' }],
        },
      ],
      [
        'trips__ridge-hike:u1',
        {
          unitId: 'trips__ridge-hike:u1',
          kind: 'page-detail',
          pageSlug: 'us-en-trips-ridge-hike-htm',
          pageUrl: '/us/en/trips/ridge-hike.htm?ref=list#top',
          slots: [{ slotId: 'heading', role: 'heading', value: 'Ridge Hike' }],
        },
      ],
      [
        'guides__learn-html:u1',
        {
          unitId: 'guides__learn-html:u1',
          kind: 'page-detail',
          pageSlug: 'guides__learn-html',
          pageUrl: 'https://example.org/guides/learn-html',
          slots: [{ slotId: 'heading', role: 'heading', value: 'Learn HTML' }],
        },
      ],
    ]);

    const items = builder.extractCandidateItems(candidateMeasures, unitById);

    assert.equal(items[0].documentName, 'coastal-camp');
    assert.equal(items[1].documentName, 'ridge-hike');
    assert.equal(items[2].documentName, 'learn-html');
  });

  it('strips trailing -html suffix from fallback pageSlug only when source pageUrl ends with .html or .htm', () => {
    const builder = new DocumentBuilder();
    const candidateMeasures = {
      items: [
        { itemIndex: 1, unitIds: ['fallback-html:u1'], pageSlugs: ['trips__alpine-loop-html'] },
        { itemIndex: 2, unitIds: ['fallback-plain:u1'], pageSlugs: ['guides__intro-html'] },
      ],
    };
    const unitById = new Map([
      [
        'fallback-html:u1',
        {
          unitId: 'fallback-html:u1',
          kind: 'page-detail',
          pageSlug: 'trips__alpine-loop-html',
          pageUrl: 'not-a-valid-url.html',
          slots: [{ slotId: 'heading', role: 'heading', value: 'Alpine Loop' }],
        },
      ],
      [
        'fallback-plain:u1',
        {
          unitId: 'fallback-plain:u1',
          kind: 'page-detail',
          pageSlug: 'guides__intro-html',
          pageUrl: '',
          slots: [{ slotId: 'heading', role: 'heading', value: 'Intro HTML' }],
        },
      ],
    ]);

    const items = builder.extractCandidateItems(candidateMeasures, unitById);

    assert.equal(items[0].documentName, 'alpine-loop');
    assert.equal(items[1].documentName, 'intro-html');
  });

  it('supports string-list fields as string arrays with optional closed-list enum items', () => {
    const builder = new DocumentBuilder();
    const input = {
      candidateId: 'cand-articles',
      naming: { singular: 'article', plural: 'articles', title: 'Article' },
      fields: [
        { slotId: 'heading', key: 'title', title: 'Title', kind: 'string', required: true },
        {
          slotId: 'tags',
          key: 'topics',
          title: 'Topics',
          itemTitle: 'Topic',
          kind: 'string-list',
          enumValues: ['Design', 'Architecture', 'Testing'],
          enumEvidence: { source: 'filter-select', evidenceId: 'ev-filter-1' },
          required: false,
        },
      ],
      items: [
        {
          documentName: 'clean-models',
          sourcePageSlug: 'articles__clean-models',
          sourcePageUrl: 'https://example.org/articles/clean-models',
          unitIds: ['articles__clean-models:u1'],
          slotValues: {
            heading: { value: 'Clean Models', domPath: 'main > h1', evidenceId: 'ev-1' },
            tags: { values: ['Design', 'Architecture'], value: 'Design, Architecture', domPath: 'main > div.tags', evidenceId: 'ev-2' },
          },
        },
      ],
    };

    const built = builder.buildTypeBundle(input);

    const topicsSchema = built.primaryType.schema.properties.data.properties.topics;
    assert.equal(topicsSchema.type, 'array');
    assert.equal(topicsSchema.items.type, 'string');
    assert.equal(topicsSchema.items.title, 'Topic');
    assert.deepEqual(topicsSchema.items.enum, ['Design', 'Architecture', 'Testing']);
    assert.deepEqual(built.primaryType.documents[0].document.data.topics, ['Design', 'Architecture']);
    assert.equal(built.primaryType.documents[0].document.metadata.schemaName, 'article');
  });

  it('omits empty image alt, normalizes calendar/datetime dates to ISO YYYY-MM-DD and stores href for url fields', () => {
    const builder = new DocumentBuilder();
    const input = {
      candidateId: 'cand-webinars',
      naming: { singular: 'webinar', plural: 'webinars', title: 'Webinar' },
      fields: [
        { slotId: 'heading', key: 'title', title: 'Title', kind: 'string', required: true },
        { slotId: 'date', key: 'event-date', title: 'Event Date', kind: 'date', required: true },
        { slotId: 'published', key: 'published-date', title: 'Published Date', kind: 'date', required: false },
        { slotId: 'cover', key: 'cover-image', title: 'Cover Image', kind: 'image', required: false },
        { slotId: 'cta', key: 'watch-url', title: 'Watch URL', kind: 'url', required: false },
      ],
      items: [
        {
          documentName: 'schema-deep-dive',
          sourcePageSlug: 'webinars__schema-deep-dive',
          sourcePageUrl: 'https://example.org/webinars/schema-deep-dive',
          unitIds: ['webinars__schema-deep-dive:u1'],
          slotValues: {
            heading: { value: 'Schema Deep Dive', domPath: 'main > h1', evidenceId: 'ev-1' },
            date: { value: 'March 14, 2027', domPath: 'main > span.date', evidenceId: 'ev-2' },
            published: { value: '2027-01-05T09:30:00Z', datetime: '2027-01-05T09:30:00Z', domPath: 'main > time', evidenceId: 'ev-3' },
            cover: { src: '/media/webinar.jpg', alt: '', domPath: 'main > img', evidenceId: 'ev-4' },
            cta: { value: 'Watch now', href: 'https://example.org/watch/schema-deep-dive', domPath: 'main > a', evidenceId: 'ev-5' },
          },
        },
      ],
    };

    const built = builder.buildTypeBundle(input);

    const data = built.primaryType.documents[0].document.data;
    assert.equal(data['event-date'], '2027-03-14');
    assert.equal(data['published-date'], '2027-01-05');
    assert.deepEqual(data['cover-image'], { src: '/media/webinar.jpg' });
    assert.equal('alt' in data['cover-image'], false);
    assert.equal(data['watch-url'], 'https://example.org/watch/schema-deep-dive');
  });

  it('uses injected sharedRefs across metadata, image, file and BodySection $defs', () => {
    const customRefs = {
      metadata: 'https://headless.adobe.net/schemas/shared/metadata/versions/2.0.0',
      image: 'https://headless.adobe.net/schemas/shared/image/versions/2.0.0',
      file: 'https://headless.adobe.net/schemas/shared/file/versions/2.0.0',
    };
    const builder = new DocumentBuilder({ sharedRefs: customRefs });

    const built = builder.buildTypeBundle({
      candidateId: 'cand-guides',
      naming: { singular: 'guide', plural: 'guides', title: 'Guide' },
      fields: [
        { slotId: 'cover', key: 'cover', title: 'Cover', kind: 'image', required: false },
        { slotId: 'attachment', key: 'attachment', title: 'Attachment', kind: 'file', required: false },
        { slotId: 'body', key: 'body', title: 'Body', kind: 'body-sections', required: false },
      ],
      items: [],
    });

    const schema = built.primaryType.schema;
    assert.equal(schema.properties.metadata.$ref, customRefs.metadata);
    assert.equal(schema.properties.data.properties.cover.$ref, customRefs.image);
    assert.equal(schema.properties.data.properties.attachment.$ref, customRefs.file);
    assert.equal(schema.$defs.BodySection.properties.image.$ref, customRefs.image);
    assert.equal(schema.$defs.BodySection.properties.file.$ref, customRefs.file);
  });

  it('omits unused image and file subfields from $defs.BodySection based on assembled documents', () => {
    const builder = new DocumentBuilder();

    const built = builder.buildTypeBundle({
      candidateId: 'cand-guides',
      naming: { singular: 'guide', plural: 'guides', title: 'Guide' },
      fields: [
        { slotId: 'heading', key: 'title', title: 'Title', kind: 'string', required: true },
        { slotId: 'body', key: 'body', title: 'Body', kind: 'body-sections', required: true },
      ],
      items: [
        {
          documentName: 'first-guide',
          sourcePageSlug: 'guides__first',
          sourcePageUrl: 'https://example.org/guides/first',
          unitIds: ['guides__first:u1'],
          slotValues: {
            heading: { value: 'First Guide', domPath: 'main > h1', evidenceId: 'ev-1' },
            body: {
              value: 'Intro and diagram',
              rawHtml: '<p>Intro paragraph.</p><figure><img src="/media/diagram.png" alt="Diagram"></figure>',
              domPath: 'main > div.body',
              evidenceId: 'ev-2',
            },
          },
        },
      ],
    });

    const bodySectionProps = built.primaryType.schema.$defs.BodySection.properties;
    assert.equal('text' in bodySectionProps, true);
    assert.equal('image' in bodySectionProps, true);
    assert.equal('file' in bodySectionProps, false);
  });
});
