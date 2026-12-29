import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GroupMeasurer } from '../core/group-measurer.mjs';

function buildFixtureFacts() {
  return {
    pages: [
      { slug: 'events', url: 'https://example.org/events', title: 'Events' },
      { slug: 'events__spring', url: 'https://example.org/events/spring', title: 'Spring Workshop' },
      { slug: 'events__summer', url: 'https://example.org/events/summer', title: 'Summer Summit' },
      { slug: 'events__autumn', url: 'https://example.org/events/autumn', title: 'Autumn Clinic' },
      { slug: 'about', url: 'https://example.org/about', title: 'About' },
    ],
    units: [
      {
        unitId: 'events:u1',
        pageSlug: 'events',
        pageUrl: 'https://example.org/events',
        kind: 'repeated-item',
        signature: 'li.event-card',
        slots: [
          { slotId: 'heading', role: 'heading', value: 'Spring Workshop', evidenceId: 'ev-1' },
          { slotId: 'date', role: 'date', value: '2026-04-10', evidenceId: 'ev-2' },
          { slotId: 'link', role: 'link', value: 'Read more', href: '/events/spring', evidenceId: 'ev-3' },
        ],
      },
      {
        unitId: 'events:u2',
        pageSlug: 'events',
        pageUrl: 'https://example.org/events',
        kind: 'repeated-item',
        signature: 'li.event-card',
        slots: [
          { slotId: 'heading', role: 'heading', value: 'Summer Summit', evidenceId: 'ev-4' },
          { slotId: 'date', role: 'date', value: '2026-07-15', evidenceId: 'ev-5' },
          { slotId: 'link', role: 'link', value: 'Read more', href: '/events/summer', evidenceId: 'ev-6' },
        ],
      },
      {
        unitId: 'events:u3',
        pageSlug: 'events',
        pageUrl: 'https://example.org/events',
        kind: 'repeated-item',
        signature: 'li.event-card',
        slots: [
          { slotId: 'heading', role: 'heading', value: 'Autumn Clinic', evidenceId: 'ev-7' },
          { slotId: 'date', role: 'date', value: '2026-10-05', evidenceId: 'ev-8' },
          { slotId: 'link', role: 'link', value: 'Read more', href: '/events/autumn', evidenceId: 'ev-9' },
        ],
      },
      {
        unitId: 'events__spring:u1',
        pageSlug: 'events__spring',
        pageUrl: 'https://example.org/events/spring',
        kind: 'page-detail',
        signature: 'article.event-detail',
        slots: [
          { slotId: 'heading', role: 'heading', value: 'Spring Workshop', evidenceId: 'ev-10' },
          { slotId: 'date', role: 'date', value: '2026-04-10', evidenceId: 'ev-11' },
          { slotId: 'text', role: 'text', value: 'Full workshop details and schedule.', evidenceId: 'ev-12' },
        ],
      },
      {
        unitId: 'events:u4',
        pageSlug: 'events',
        pageUrl: 'https://example.org/events',
        kind: 'section',
        signature: 'section.promo-band',
        slots: [
          { slotId: 'heading', role: 'heading', value: 'Subscribe to our newsletter', evidenceId: 'ev-13' },
        ],
      },
      {
        unitId: 'about:u1',
        pageSlug: 'about',
        pageUrl: 'https://example.org/about',
        kind: 'section',
        signature: 'section.promo-band',
        slots: [
          { slotId: 'heading', role: 'heading', value: 'Subscribe to our newsletter', evidenceId: 'ev-14' },
        ],
      },
    ],
    hints: {
      urlPatterns: [{ pattern: '/events/<slug>', count: 3, slugs: ['events__spring', 'events__summer', 'events__autumn'] }],
      feeds: ['/events/feed.xml'],
      listingSignals: [{ pageSlug: 'events', repeatedGroups: 1, hasPagination: true, hasFilters: false }],
    },
    evidence: [
      { id: 'ev-1', layer: 'structural', pageSlug: 'events', value: 'Spring Workshop' },
      { id: 'ev-rel-1', layer: 'relational', pageSlug: 'events', value: '/events/spring' },
      { id: 'ev-13', layer: 'structural', pageSlug: 'events', value: 'Subscribe to our newsletter' },
      { id: 'ev-14', layer: 'structural', pageSlug: 'about', value: 'Subscribe to our newsletter' },
    ],
  };
}

describe('GroupMeasurer', () => {
  it('deduplicates matched card and detail units into one item and computes slot metrics', () => {
    const facts = buildFixtureFacts();
    const groups = {
      candidates: [
        {
          candidateId: 'cand-events',
          unitIds: ['events:u1', 'events:u2', 'events:u3', 'events__spring:u1'],
          evidenceIds: ['ev-1'],
        },
      ],
      sameItemMatches: [
        {
          sourceUnitId: 'events:u1',
          targetUnitId: 'events__spring:u1',
          relationship: 'same-item',
          evidenceIds: ['ev-rel-1'],
        },
      ],
    };
    const measurer = new GroupMeasurer();

    const result = measurer.measure(facts, groups);

    assert.equal(result.valid, true);
    assert.equal(result.candidates.length, 1);
    const candidate = result.candidates[0];
    assert.equal(candidate.unitCount, 4);
    assert.equal(candidate.capturedItemCount, 3);
    assert.equal(candidate.totalItemCount, 3);
    assert.equal(candidate.shownOutsidePage, true);
    const headingSlot = candidate.slots.find((slot) => slot.slotId === 'heading');
    const linkSlot = candidate.slots.find((slot) => slot.slotId === 'link');
    const textSlot = candidate.slots.find((slot) => slot.slotId === 'text');
    assert.equal(headingSlot.fillRate, 1);
    assert.equal(headingSlot.varies, true);
    assert.equal(headingSlot.samples.length, 3);
    assert.equal(linkSlot.varies, true);
    assert.equal(linkSlot.inferredValueShape, 'url');
    assert.deepEqual(linkSlot.samples, ['/events/spring', '/events/summer', '/events/autumn']);
    assert.equal(textSlot.presentCount, 1);
  });

  it('keeps fixed-label links with identical href as non-varying while varying hrefs mark varies true and shape url', () => {
    const facts = {
      pages: [{ slug: 'catalog', url: 'https://example.org/catalog' }],
      units: [1, 2, 3].map((index) => ({
        unitId: `catalog:u${index}`,
        pageSlug: 'catalog',
        pageUrl: 'https://example.org/catalog',
        kind: 'repeated-item',
        signature: 'li.item',
        slots: [
          { slotId: 'heading', role: 'heading', value: `Item ${index}`, evidenceId: `ev-h-${index}` },
          { slotId: 'cta', role: 'link', value: 'View item', href: `https://example.org/items/${index}`, evidenceId: `ev-c-${index}` },
          { slotId: 'help', role: 'link', value: 'Need help', href: 'https://example.org/support', evidenceId: `ev-s-${index}` },
        ],
      })),
      hints: { urlPatterns: [], feeds: [], listingSignals: [] },
      evidence: [{ id: 'ev-h-1', layer: 'structural', pageSlug: 'catalog' }],
    };
    const groups = {
      candidates: [{ candidateId: 'cand-catalog', unitIds: ['catalog:u1', 'catalog:u2', 'catalog:u3'], evidenceIds: ['ev-h-1'] }],
      sameItemMatches: [],
    };
    const measurer = new GroupMeasurer();

    const result = measurer.measure(facts, groups);

    const ctaSlot = result.candidates[0].slots.find((slot) => slot.slotId === 'cta');
    const helpSlot = result.candidates[0].slots.find((slot) => slot.slotId === 'help');
    assert.equal(ctaSlot.varies, true);
    assert.equal(ctaSlot.inferredValueShape, 'url');
    assert.deepEqual(ctaSlot.samples, [
      'https://example.org/items/1',
      'https://example.org/items/2',
      'https://example.org/items/3',
    ]);
    assert.equal(helpSlot.varies, false);
  });

  it('detects a single item shown across multiple pages', () => {
    const facts = buildFixtureFacts();
    const groups = {
      candidates: [
        {
          candidateId: 'cand-promo',
          unitIds: ['events:u4', 'about:u1'],
          evidenceIds: ['ev-13', 'ev-14'],
        },
      ],
      sameItemMatches: [
        {
          sourceUnitId: 'events:u4',
          targetUnitId: 'about:u1',
          relationship: 'same-item',
          evidenceIds: ['ev-13', 'ev-14'],
        },
      ],
    };
    const measurer = new GroupMeasurer();

    const result = measurer.measure(facts, groups);

    assert.equal(result.valid, true);
    const promo = result.candidates[0];
    assert.equal(promo.capturedItemCount, 1);
    assert.equal(promo.distinctPageCount, 2);
    assert.equal(promo.shownOutsidePage, true);
  });

  it('fails claim verification when a candidate references a unit ID absent from facts', () => {
    const facts = buildFixtureFacts();
    const groups = {
      candidates: [
        {
          candidateId: 'cand-bad',
          unitIds: ['events:u999'],
          evidenceIds: ['ev-1'],
        },
      ],
      sameItemMatches: [],
    };
    const measurer = new GroupMeasurer();

    const result = measurer.measure(facts, groups);

    assert.equal(result.valid, false);
    assert.equal(result.errors.some((error) => error.includes('events:u999')), true);
  });

  it('fails claim verification when an evidence ID does not exist in facts', () => {
    const facts = buildFixtureFacts();
    const groups = {
      candidates: [
        {
          candidateId: 'cand-bad-ev',
          unitIds: ['events:u1'],
          evidenceIds: ['ev-does-not-exist'],
        },
      ],
      sameItemMatches: [],
    };
    const measurer = new GroupMeasurer();

    const result = measurer.measure(facts, groups);

    assert.equal(result.valid, false);
    assert.equal(result.errors.some((error) => error.includes('ev-does-not-exist')), true);
  });

  it('summarizes bodyShapes counts for inline images, files and complex blocks across items', () => {
    const facts = {
      pages: [
        { slug: 'news__one', url: 'https://example.org/news/one' },
        { slug: 'news__two', url: 'https://example.org/news/two' },
        { slug: 'news__three', url: 'https://example.org/news/three' },
      ],
      units: [
        {
          unitId: 'news__one:u1',
          pageSlug: 'news__one',
          pageUrl: 'https://example.org/news/one',
          kind: 'page-detail',
          signature: 'article',
          slots: [
            { slotId: 'heading', role: 'heading', value: 'First Story', evidenceId: 'ev-1' },
            { slotId: 'body', role: 'body', value: 'Plain prose only', rawHtml: '<p>Plain prose only.</p>', evidenceId: 'ev-2' },
          ],
        },
        {
          unitId: 'news__two:u1',
          pageSlug: 'news__two',
          pageUrl: 'https://example.org/news/two',
          kind: 'page-detail',
          signature: 'article',
          slots: [
            { slotId: 'heading', role: 'heading', value: 'Second Story', evidenceId: 'ev-3' },
            { slotId: 'body', role: 'body', value: 'Story with photo', rawHtml: '<p>Intro</p><img src="/media/a.jpg">', evidenceId: 'ev-4' },
          ],
        },
        {
          unitId: 'news__three:u1',
          pageSlug: 'news__three',
          pageUrl: 'https://example.org/news/three',
          kind: 'page-detail',
          signature: 'article',
          slots: [
            { slotId: 'heading', role: 'heading', value: 'Third Story', evidenceId: 'ev-6' },
            { slotId: 'body', role: 'body', value: 'Story with file and table', rawHtml: '<p>Summary</p><a href="/files/brief.pdf">PDF</a><table><tr><td>1</td></tr></table>', evidenceId: 'ev-7' },
          ],
        },
      ],
      hints: { urlPatterns: [], feeds: [], listingSignals: [] },
      evidence: [{ id: 'ev-1', layer: 'structural', pageSlug: 'news__one' }],
    };
    const groups = {
      candidates: [{ candidateId: 'cand-news', unitIds: ['news__one:u1', 'news__two:u1', 'news__three:u1'], evidenceIds: ['ev-1'] }],
      sameItemMatches: [],
    };
    const measurer = new GroupMeasurer();

    const result = measurer.measure(facts, groups);

    assert.deepEqual(result.candidates[0].bodyShapes, {
      itemsWithBody: 3,
      itemsWithInlineImages: 1,
      itemsWithInlineFiles: 1,
      itemsWithTablesOrWidgets: 1,
    });
  });

  it('caps sample values per slot at three distinct samples', () => {
    const facts = {
      pages: [{ slug: 'catalog', url: 'https://example.org/catalog' }],
      units: [1, 2, 3, 4].map((index) => ({
        unitId: `catalog:u${index}`,
        pageSlug: 'catalog',
        pageUrl: 'https://example.org/catalog',
        kind: 'repeated-item',
        signature: 'li.item',
        slots: [{ slotId: 'heading', role: 'heading', value: `Item ${index}`, evidenceId: `ev-${index}` }],
      })),
      hints: { urlPatterns: [], feeds: [], listingSignals: [] },
      evidence: [1, 2, 3, 4].map((index) => ({ id: `ev-${index}`, layer: 'structural', pageSlug: 'catalog' })),
    };
    const groups = {
      candidates: [
        {
          candidateId: 'cand-catalog',
          unitIds: ['catalog:u1', 'catalog:u2', 'catalog:u3', 'catalog:u4'],
          evidenceIds: ['ev-1'],
        },
      ],
      sameItemMatches: [],
    };
    const measurer = new GroupMeasurer();

    const result = measurer.measure(facts, groups);

    const headingSlot = result.candidates[0].slots[0];
    assert.equal(headingSlot.samples.length, 3);
    assert.deepEqual(headingSlot.samples, ['Item 1', 'Item 2', 'Item 3']);
  });
});
