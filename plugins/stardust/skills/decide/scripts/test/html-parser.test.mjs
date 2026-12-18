import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  decodeHtmlEntities,
  domPathOf,
  findAll,
  findByTag,
  findFirst,
  getAttr,
  getClasses,
  innerHtml,
  outerHtml,
  parseHtml,
  textContent,
} from '../core/html-parser.mjs';

describe('html-parser', () => {
  it('parses nested elements, void elements and text nodes into a tree', () => {
    const html = '<main><section class="hero"><h1>Welcome</h1><img src="/a.jpg" alt="Cover"><p>Intro text</p></section></main>';

    const doc = parseHtml(html);

    const section = findFirst(doc, (el) => el.tag === 'section');
    assert.equal(section.tag, 'section');
    assert.deepEqual(getClasses(section), ['hero']);
    const img = findFirst(section, (el) => el.tag === 'img');
    assert.equal(getAttr(img, 'src'), '/a.jpg');
    assert.equal(getAttr(img, 'alt'), 'Cover');
    assert.equal(textContent(section), 'Welcome Intro text');
  });

  it('returns undefined when an attribute or element is missing', () => {
    const doc = parseHtml('<div><p>Hello</p></div>');
    const para = findFirst(doc, (el) => el.tag === 'p');

    const missingAttr = getAttr(para, 'data-missing');
    const missingEl = findFirst(doc, (el) => el.tag === 'article');

    assert.equal(missingAttr, undefined);
    assert.equal(missingEl, undefined);
  });

  it('skips script and style contents in textContent while preserving raw script text', () => {
    const html = '<div><style>.x{color:red}</style><script type="application/ld+json">{"@type":"Event"}</script><p>Visible</p></div>';

    const doc = parseHtml(html);

    const div = findFirst(doc, (el) => el.tag === 'div');
    const script = findFirst(doc, (el) => el.tag === 'script');
    assert.equal(textContent(div), 'Visible');
    assert.equal(script.children[0].value, '{"@type":"Event"}');
  });

  it('decodes named and numeric HTML entities cleanly', () => {
    const input = 'AT&amp;T &mdash; &quot;quoted&quot; &#39;ok&#39; &#x20AC;10&nbsp;net';

    const decoded = decodeHtmlEntities(input);

    assert.equal(decoded, 'AT&T \u2014 "quoted" \'ok\' \u20AC10 net');
  });

  it('ignores HTML comments and computes stable DOM paths', () => {
    const html = '<main><!-- comment --><section class="list"><article><h2>First</h2></article><article><h2>Second</h2></article></section></main>';

    const doc = parseHtml(html);
    const articles = findByTag(doc, 'article');

    assert.equal(articles.length, 2);
    assert.equal(domPathOf(articles[0]), 'main > section.list > article:nth-of-type(1)');
    assert.equal(domPathOf(articles[1]), 'main > section.list > article:nth-of-type(2)');
  });

  it('serializes innerHtml and outerHtml accurately for rich content', () => {
    const html = '<div class="body"><p>Read <a href="https://example.com/guide">the guide</a>.</p></div>';

    const doc = parseHtml(html);
    const div = findFirst(doc, (el) => el.tag === 'div');

    assert.equal(innerHtml(div), '<p>Read <a href="https://example.com/guide">the guide</a>.</p>');
    assert.equal(outerHtml(div), '<div class="body"><p>Read <a href="https://example.com/guide">the guide</a>.</p></div>');
  });

  it('handles unclosed tags gracefully without losing following siblings', () => {
    const html = '<ul><li>One<li>Two<li>Three</ul>';

    const doc = parseHtml(html);
    const items = findAll(doc, (el) => el.tag === 'li');

    assert.equal(items.length, 3);
    assert.deepEqual(items.map((el) => textContent(el)), ['One', 'Two', 'Three']);
  });
});
