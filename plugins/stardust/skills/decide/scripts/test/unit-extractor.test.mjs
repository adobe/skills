import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeSignature,
  extractSiteFacts,
  filterMeaningfulClasses,
  mergeRuntimeFacts,
} from '../core/unit-extractor.mjs';

const LISTING_HTML = `<!doctype html>
<html lang="en">
<head>
  <title>Events | Example Org</title>
  <link rel="alternate" type="application/rss+xml" href="/events/feed.xml">
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"ItemList","name":"Events"}</script>
</head>
<body>
  <header class="site-header">
    <nav aria-label="Main">
      <a href="/">Home</a>
      <a href="/events">Events</a>
      <a href="/about">About</a>
    </nav>
  </header>
  <div id="onetrust-consent-sdk" class="cookie-banner">Accept all cookies</div>
  <main>
    <section class="hero p-8 flex bg-blue-500 css-1a2b3c4">
      <h1>Upcoming events</h1>
      <p>Join our workshops across the year.</p>
    </section>
    <section class="event-grid">
      <ul class="cards">
        <li class="event-card p-4">
          <img src="/media/ev1.jpg" alt="Spring workshop">
          <h3><a href="/events/spring-workshop">Spring Workshop</a></h3>
          <time datetime="2026-04-10">April 10, 2026</time>
          <p>Hands-on modeling session.</p>
        </li>
        <li class="event-card p-4">
          <img src="/media/ev2.jpg" alt="Summer summit">
          <h3><a href="/events/summer-summit">Summer Summit</a></h3>
          <time datetime="2026-07-15">July 15, 2026</time>
          <p>Annual community summit.</p>
        </li>
        <li class="event-card p-4">
          <img src="/media/ev3.jpg" alt="Autumn clinic">
          <h3><a href="/events/autumn-clinic">Autumn Clinic</a></h3>
          <time datetime="2026-10-05">October 5, 2026</time>
          <p>Deep-dive architecture clinic.</p>
        </li>
      </ul>
      <nav class="pagination"><a rel="next" href="/events?page=2">Next</a></nav>
    </section>
  </main>
  <footer class="site-footer"><p>Copyright Example Org</p></footer>
</body>
</html>`;

const DETAIL_HTML = `<!doctype html>
<html lang="en">
<head>
  <title>Spring Workshop | Example Org</title>
  <meta property="og:type" content="article">
</head>
<body class="single-event">
  <header><nav><a href="/events">Events</a></nav></header>
  <main>
    <article class="event-detail">
      <h1>Spring Workshop</h1>
      <time datetime="2026-04-10">April 10, 2026</time>
      <img src="/media/ev1.jpg" alt="Spring workshop">
      <p>Hands-on modeling session for content architects.</p>
      <a href="/files/syllabus.pdf">Download syllabus</a>
    </article>
  </main>
  <footer><p>Copyright Example Org</p></footer>
</body>
</html>`;

describe('unit-extractor', () => {
  it('filters utility and hashed classes while keeping meaningful semantic classes', () => {
    const classes = ['event-card', 'p-4', 'mx-auto', 'flex', 'css-9f8a7b6', 'sc-ab12cd', 'md:grid', 'is-active'];

    const kept = filterMeaningfulClasses(classes);

    assert.deepEqual(kept, ['event-card']);
  });

  it('computes a deterministic signature with sorted child-slot skeleton when classes are absent', () => {
    const sig = computeSignature('li', [], ['image', 'heading', 'text']);

    assert.equal(sig, 'li[heading+image+text]');
  });

  it('excludes header, footer, navigation and consent banners from extracted units', () => {
    const capture = {
      pages: [{ slug: 'events', url: 'https://example.org/events', html: LISTING_HTML, pageData: {} }],
    };

    const facts = extractSiteFacts(capture);

    const allTexts = facts.units.map((u) => u.slots.map((s) => s.value).join(' ')).join(' ');
    assert.equal(allTexts.includes('Accept all cookies'), false);
    assert.equal(allTexts.includes('Copyright Example Org'), false);
    assert.equal(facts.hints.navLabels.some((n) => n.label === 'Events'), true);
  });

  it('extracts repeated event cards with matching signatures, slots and evidence IDs', () => {
    const capture = {
      pages: [{ slug: 'events', url: 'https://example.org/events', html: LISTING_HTML, pageData: {} }],
    };

    const facts = extractSiteFacts(capture);

    const cards = facts.units.filter((u) => u.kind === 'repeated-item');
    assert.equal(cards.length, 3);
    assert.equal(new Set(cards.map((c) => c.signature)).size, 1);
    assert.equal(cards[0].signature, 'li.event-card');
    assert.equal(cards[0].slots.some((s) => s.role === 'image' && s.src === '/media/ev1.jpg'), true);
    assert.equal(cards[0].slots.some((s) => s.role === 'date' && s.value === '2026-04-10'), true);
    assert.equal(cards[0].slots.every((s) => typeof s.evidenceId === 'string' && s.evidenceId.length > 0), true);
  });

  it('detects relational links between listing cards and captured detail pages', () => {
    const capture = {
      pages: [
        { slug: 'events', url: 'https://example.org/events', html: LISTING_HTML, pageData: {} },
        { slug: 'events__spring-workshop', url: 'https://example.org/events/spring-workshop', html: DETAIL_HTML, pageData: {} },
      ],
    };

    const facts = extractSiteFacts(capture);

    const link = facts.relationalLinks.find(
      (r) => r.sourcePageSlug === 'events' && r.targetPageSlug === 'events__spring-workshop',
    );
    assert.notEqual(link, undefined);
    assert.equal(link.matchReasons.includes('href-link'), true);
    assert.equal(link.sharedValues.includes('Spring Workshop'), true);
  });

  it('collects site hints including URL patterns, feeds, declared types and pagination signals', () => {
    const capture = {
      pages: [
        { slug: 'events', url: 'https://example.org/events', html: LISTING_HTML, pageData: {} },
        { slug: 'events__spring-workshop', url: 'https://example.org/events/spring-workshop', html: DETAIL_HTML, pageData: {} },
        { slug: 'events__summer-summit', url: 'https://example.org/events/summer-summit', html: DETAIL_HTML, pageData: {} },
      ],
    };

    const facts = extractSiteFacts(capture);

    assert.equal(facts.hints.feeds.includes('/events/feed.xml'), true);
    assert.equal(facts.hints.declaredTypes.some((d) => d.type === 'ItemList' && d.source === 'json-ld'), true);
    assert.equal(facts.hints.declaredTypes.some((d) => d.type === 'event' && d.source === 'cms-class'), true);
    assert.equal(facts.hints.urlPatterns.some((p) => p.pattern === '/events/<slug>' && p.count === 2), true);
    assert.equal(facts.hints.listingSignals.some((s) => s.pageSlug === 'events' && s.hasPagination), true);
  });

  it('falls back to pageData JSON when captured sibling HTML is absent', () => {
    const capture = {
      pages: [
        {
          slug: 'about',
          url: 'https://example.org/about',
          html: undefined,
          pageData: {
            title: 'About Example Org',
            landmarks: [
              {
                tag: 'main',
                children: [
                  {
                    tag: 'section',
                    classes: ['intro'],
                    innerTextSummary: 'We build open standards.',
                    body: ['We build open standards.'],
                  },
                ],
              },
            ],
          },
        },
      ],
    };

    const facts = extractSiteFacts(capture);

    assert.equal(facts.units.length, 1);
    assert.equal(facts.units[0].signature, 'section.intro');
    assert.equal(facts.units[0].slots.some((s) => s.value === 'We build open standards.'), true);
  });

  it('merges runtime probe results and preserves unknown status with reason', () => {
    const capture = {
      pages: [{ slug: 'events', url: 'https://example.org/events', html: LISTING_HTML, pageData: {} }],
    };
    const baseFacts = extractSiteFacts(capture);

    const merged = mergeRuntimeFacts(baseFacts, {
      status: 'unknown',
      reason: 'offline mode (--live not set)',
      pages: {},
    });

    assert.equal(merged.runtime.status, 'unknown');
    assert.equal(merged.runtime.reason, 'offline mode (--live not set)');
  });

  it('preserves header and footer inside main/article detail pages and keeps main detail cohesive when no article wrapper exists', () => {
    const html = `<!doctype html>
<html>
<head>
  <meta property="og:image" content="https://example.org/media/og-cover.jpg">
  <meta property="og:image:alt" content="OG Cover">
</head>
<body>
  <header class="site-header"><nav><a href="/">Home</a></nav></header>
  <main>
    <header class="post-header">
      <h1>Designing Structured Models</h1>
      <time datetime="2026-08-14">August 14, 2026</time>
      <div class="post-tags">
        <a class="tag-pill" href="/tags/design">Design</a>
        <a class="tag-pill" href="/tags/systems">Systems</a>
        <a class="tag-pill" href="/tags/schemas">Schemas</a>
      </div>
    </header>
    <div class="post-body">
      <p>First paragraph of the article body.</p>
      <p>Second paragraph with <a href="https://example.org/ref">a reference</a>.</p>
      <ul>
        <li>Plain bullet one</li>
        <li>Plain bullet two</li>
        <li>Plain bullet three</li>
      </ul>
      <figure><img src="/media/fig1.png" alt="Figure one"></figure>
      <figure><img src="/media/fig2.png" alt="Figure two"></figure>
    </div>
    <footer class="post-footer"><p class="post-author">Jane Doe</p></footer>
    <aside class="sidebar"><p>Sidebar promo</p></aside>
  </main>
  <footer class="site-footer"><p>Global Copyright</p></footer>
</body>
</html>`;
    const capture = {
      pages: [{ slug: 'articles__designing', url: 'https://example.org/articles/designing', html, pageData: {} }],
    };

    const facts = extractSiteFacts(capture);

    const detailUnits = facts.units.filter((unit) => unit.kind === 'page-detail');
    const repeatedItems = facts.units.filter((unit) => unit.kind === 'repeated-item');
    assert.equal(detailUnits.length, 1);
    assert.equal(repeatedItems.length, 0);
    const detail = detailUnits[0];
    assert.equal(detail.slots.some((slot) => slot.role === 'heading' && slot.value === 'Designing Structured Models'), true);
    assert.equal(detail.slots.some((slot) => slot.role === 'date' && slot.value === '2026-08-14'), true);
    const tagSlot = detail.slots.find((slot) => slot.role === 'tag-list');
    assert.notEqual(tagSlot, undefined);
    assert.deepEqual(tagSlot.values, ['Design', 'Systems', 'Schemas']);
    const bodySlot = detail.slots.find((slot) => slot.role === 'body');
    assert.notEqual(bodySlot, undefined);
    assert.match(bodySlot.rawHtml, /First paragraph/);
    assert.match(bodySlot.rawHtml, /Plain bullet one/);
    assert.equal(detail.slots.some((slot) => slot.slotId === 'author' && slot.value === 'Jane Doe'), true);
    assert.equal(detail.slots.some((slot) => slot.slotId === 'og-image' && slot.src === 'https://example.org/media/og-cover.jpg'), true);
    assert.equal(detail.slots.some((slot) => String(slot.value).includes('Sidebar promo')), false);
    assert.equal(detail.slots.some((slot) => String(slot.value).includes('Global Copyright')), false);
  });

  it('keeps an article page-detail unit intact when it contains nested lists and derives stable semantic slot IDs across cards with optional fields', () => {
    const html = `<!doctype html>
<html>
<body>
  <main>
    <article class="guide-detail">
      <header>
        <h1>API Migration Guide</h1>
      </header>
      <div class="guide-content">
        <p>Step one explains schemas.</p>
        <p>Step two explains validation.</p>
        <ul>
          <li>First checklist item</li>
          <li>Second checklist item</li>
        </ul>
      </div>
    </article>
    <section class="related-guides">
      <ul class="guide-cards">
        <li class="guide-card">
          <p class="guide-card__eyebrow">Featured</p>
          <h3 class="guide-card__title">Guide Alpha</h3>
          <p class="guide-card__summary">Alpha summary</p>
        </li>
        <li class="guide-card">
          <h3 class="guide-card__title">Guide Beta</h3>
          <p class="guide-card__summary">Beta summary</p>
        </li>
      </ul>
    </section>
  </main>
</body>
</html>`;
    const capture = {
      pages: [{ slug: 'guides__api', url: 'https://example.org/guides/api', html, pageData: {} }],
    };

    const facts = extractSiteFacts(capture);

    const detailUnits = facts.units.filter((unit) => unit.kind === 'page-detail');
    const cards = facts.units.filter((unit) => unit.kind === 'repeated-item');
    assert.equal(detailUnits.length, 1);
    assert.equal(detailUnits[0].slots.some((slot) => slot.value === 'API Migration Guide'), true);
    assert.equal(cards.length, 2);
    const alphaSummary = cards[0].slots.find((slot) => slot.value === 'Alpha summary');
    const betaSummary = cards[1].slots.find((slot) => slot.value === 'Beta summary');
    assert.equal(alphaSummary.slotId, 'summary');
    assert.equal(betaSummary.slotId, 'summary');
  });

  it('groups unwrapped multi-paragraph prose directly inside a detail article into one cohesive body slot', () => {
    const html = `<!doctype html>
<html>
<body>
  <main>
    <article class="story">
      <h1>Direct Prose Story</h1>
      <time datetime="2026-09-01">September 1, 2026</time>
      <p>Opening paragraph of the story.</p>
      <p>Second paragraph with more details.</p>
      <ul><li>Takeaway one</li><li>Takeaway two</li></ul>
    </article>
  </main>
</body>
</html>`;
    const capture = {
      pages: [{ slug: 'stories__direct', url: 'https://example.org/stories/direct', html, pageData: {} }],
    };

    const facts = extractSiteFacts(capture);

    const detail = facts.units.find((unit) => unit.kind === 'page-detail');
    assert.notEqual(detail, undefined);
    const bodySlots = detail.slots.filter((slot) => slot.role === 'body');
    const textSlots = detail.slots.filter((slot) => slot.role === 'text');
    assert.equal(bodySlots.length, 1);
    assert.equal(textSlots.length, 0);
    assert.match(bodySlots[0].rawHtml, /Opening paragraph/);
    assert.match(bodySlots[0].rawHtml, /Takeaway two/);
  });

  it('preserves datetime on time slots and extracts standalone date-matching span elements as date slots', () => {
    const html = `<!doctype html>
<html>
<body>
  <main>
    <article class="announcement">
      <header>
        <h1>Annual Release</h1>
        <time datetime="2027-03-14T15:00:00Z">March 14, 2027</time>
        <span class="release__deadline">14 April 2027</span>
      </header>
      <p>Summary of the release.</p>
    </article>
  </main>
</body>
</html>`;
    const capture = {
      pages: [{ slug: 'news__release', url: 'https://example.org/news/release', html, pageData: {} }],
    };

    const facts = extractSiteFacts(capture);

    const detail = facts.units.find((unit) => unit.kind === 'page-detail');
    const timeSlot = detail.slots.find((slot) => slot.tag === 'time');
    const spanDateSlot = detail.slots.find((slot) => slot.tag === 'span' && slot.role === 'date');
    assert.equal(timeSlot.datetime, '2027-03-14T15:00:00Z');
    assert.equal(timeSlot.value, '2027-03-14');
    assert.notEqual(spanDateSlot, undefined);
    assert.equal(spanDateSlot.slotId, 'deadline');
    assert.equal(spanDateSlot.value, '2027-04-14');
  });

  it('preserves content inside cmp-prefixed component containers instead of treating them as consent banners', () => {
    const html = `<!doctype html>
<html>
<body class="cmp-page">
  <div class="cmp-container">
    <main class="cmp-container">
      <div class="cmp-banner">
        <p>Seasonal trail alerts</p>
      </div>
      <article class="cmp-contentfragment">
        <h1 class="cmp-contentfragment__title">Alpine Trail</h1>
        <p class="cmp-contentfragment__description">High ridge loop through the valley.</p>
      </article>
      <section class="cmp-container">
        <div class="cmp-teaser">
          <h3 class="cmp-teaser__title">Ridge Pass</h3>
          <p class="cmp-teaser__description">Two-day trek.</p>
        </div>
        <div class="cmp-teaser">
          <h3 class="cmp-teaser__title">River Loop</h3>
          <p class="cmp-teaser__description">Half-day ride.</p>
        </div>
      </section>
    </main>
  </div>
</body>
</html>`;
    const capture = {
      pages: [{ slug: 'trips__alpine-trail', url: 'https://example.org/trips/alpine-trail', html, pageData: {} }],
    };

    const facts = extractSiteFacts(capture);

    const detail = facts.units.find((unit) => unit.kind === 'page-detail');
    const teasers = facts.units.filter((unit) => unit.kind === 'repeated-item');
    const allValues = facts.units.flatMap((unit) => unit.slots.map((slot) => String(slot.value || ''))).join(' ');
    assert.notEqual(detail, undefined);
    assert.equal(detail.slots.some((slot) => slot.value === 'Alpine Trail'), true);
    assert.equal(allValues.includes('Seasonal trail alerts'), true);
    assert.equal(teasers.length, 2);
    assert.equal(teasers[0].signature, 'div.cmp-teaser');
  });

  it('excludes genuine cmp consent overlays while keeping main page content', () => {
    const html = `<!doctype html>
<html>
<body>
  <main>
    <div id="cmpbox"><p>Manage privacy preferences</p></div>
    <div class="cmp-consent"><p>Choose tracking preferences</p></div>
    <div id="qc-cmp2-container"><p>Vendor privacy settings</p></div>
    <article class="story">
      <h1>Quarterly Update</h1>
      <p>Summary of product milestones.</p>
    </article>
  </main>
</body>
</html>`;
    const capture = {
      pages: [{ slug: 'news__quarterly', url: 'https://example.org/news/quarterly', html, pageData: {} }],
    };

    const facts = extractSiteFacts(capture);

    const allValues = facts.units.flatMap((unit) => unit.slots.map((slot) => String(slot.value || ''))).join(' ');
    assert.equal(allValues.includes('Quarterly Update'), true);
    assert.equal(allValues.includes('Manage privacy preferences'), false);
    assert.equal(allValues.includes('Choose tracking preferences'), false);
    assert.equal(allValues.includes('Vendor privacy settings'), false);
  });

  it('descends into bare classless section bands with distinct ids to extract nested repeated card groups', () => {
    const html = `<!doctype html>
<html>
<body>
  <main>
    <section id="about">
      <h1>Jordan Rivera</h1>
      <p>Systems architect focused on web tooling.</p>
      <a href="https://example.org/resume">Resume</a>
    </section>
    <section id="projects">
      <h2>Projects</h2>
      <div class="projects-grid">
        <article class="project-card">
          <h3>Atlas CLI</h3>
          <p>Static dependency auditor.</p>
          <a href="https://example.org/projects/atlas">View project</a>
        </article>
        <article class="project-card">
          <h3>Beacon UI</h3>
          <p>Accessible component primitives.</p>
          <a href="https://example.org/projects/beacon">View project</a>
        </article>
        <article class="project-card">
          <h3>Crest DB</h3>
          <p>Embedded document indexer.</p>
          <a href="https://example.org/projects/crest">View project</a>
        </article>
      </div>
    </section>
    <section id="experience">
      <h2>Experience</h2>
      <div class="timeline">
        <div class="role-card">
          <h3>Principal Engineer</h3>
          <p>Northwind Labs</p>
          <time datetime="2024-01-01">2024</time>
        </div>
        <div class="role-card">
          <h3>Staff Engineer</h3>
          <p>Meridian Systems</p>
          <time datetime="2021-06-01">2021</time>
        </div>
      </div>
    </section>
  </main>
</body>
</html>`;
    const capture = {
      pages: [{ slug: 'home', url: 'https://example.org/', html, pageData: {} }],
    };

    const facts = extractSiteFacts(capture);

    const projectCards = facts.units.filter((unit) => unit.kind === 'repeated-item' && unit.signature === 'article.project-card');
    const roleCards = facts.units.filter((unit) => unit.kind === 'repeated-item' && unit.signature === 'div.role-card');
    const sectionUnits = facts.units.filter((unit) => unit.kind === 'section');
    assert.equal(projectCards.length, 3);
    assert.equal(roleCards.length, 2);
    assert.equal(sectionUnits.length, 1);
    assert.equal(sectionUnits[0].slots.some((slot) => slot.value === 'Jordan Rivera'), true);
  });

  it('keeps genuine repeated classed section cards as repeated-item units', () => {
    const html = `<!doctype html>
<html>
<body>
  <main>
    <div class="events-list">
      <section id="event-1" class="event-card">
        <h3>Spring Workshop</h3>
        <p>Hands-on modeling session.</p>
        <time datetime="2026-04-10">April 10, 2026</time>
      </section>
      <section id="event-2" class="event-card">
        <h3>Summer Summit</h3>
        <p>Annual community gathering.</p>
        <time datetime="2026-07-15">July 15, 2026</time>
      </section>
      <section id="event-3" class="event-card">
        <h3>Autumn Clinic</h3>
        <p>Architecture review clinic.</p>
        <time datetime="2026-10-05">October 5, 2026</time>
      </section>
    </div>
  </main>
</body>
</html>`;
    const capture = {
      pages: [{ slug: 'events', url: 'https://example.org/events', html, pageData: {} }],
    };

    const facts = extractSiteFacts(capture);

    const eventCards = facts.units.filter((unit) => unit.kind === 'repeated-item');
    assert.equal(eventCards.length, 3);
    assert.equal(eventCards.every((card) => card.signature === 'section.event-card'), true);
  });

  it('extracts multiple distinct repeated card groups and nested sibling groups under the same parent', () => {
    const html = `<!doctype html>
<html>
<body>
  <main>
    <div class="showcase">
      <div class="featured-card">
        <h3>Featured One</h3>
        <p>First highlight.</p>
      </div>
      <div class="featured-card">
        <h3>Featured Two</h3>
        <p>Second highlight.</p>
      </div>
      <div class="compact-card">
        <h3>Compact One</h3>
        <p>First brief note.</p>
      </div>
      <div class="compact-card">
        <h3>Compact Two</h3>
        <p>Second brief note.</p>
      </div>
      <div class="awards-wrapper">
        <ul>
          <li class="award-item">
            <h4>Design Prize</h4>
            <p>Best layout tooling.</p>
          </li>
          <li class="award-item">
            <h4>Speed Prize</h4>
            <p>Fastest static build.</p>
          </li>
        </ul>
      </div>
    </div>
  </main>
</body>
</html>`;
    const capture = {
      pages: [{ slug: 'showcase', url: 'https://example.org/showcase', html, pageData: {} }],
    };

    const facts = extractSiteFacts(capture);

    const repeatedBySig = facts.units
      .filter((unit) => unit.kind === 'repeated-item')
      .reduce((counts, unit) => {
        counts[unit.signature] = (counts[unit.signature] || 0) + 1;
        return counts;
      }, {});
    assert.deepEqual(repeatedBySig, {
      'div.featured-card': 2,
      'div.compact-card': 2,
      'li.award-item': 2,
    });
  });
});
