import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  HtmlBodyConverter,
  createDefaultFieldConverterRegistry,
} from '../profiles/structured/field-converters.mjs';

describe('HtmlBodyConverter', () => {
  it('keeps formatted text without embedded media as a single rich-text value', () => {
    const html = '<p>First paragraph with <a href="https://example.org/doc">a link</a>.</p><ul><li>Point A</li><li>Point B</li></ul>';
    const converter = new HtmlBodyConverter();

    const result = converter.convert(html);

    assert.equal(result.mode, 'rich-text');
    assert.match(result.value, /<p>First paragraph/);
    assert.match(result.value, /<ul><li>Point A<\/li><li>Point B<\/li><\/ul>/);
    assert.deepEqual(result.losses, []);
  });

  it('splits text with media between paragraphs into an ordered section array preserving order', () => {
    const html = [
      '<p>Opening overview.</p>',
      '<figure><img src="/media/diagram.png" alt="Architecture diagram"></figure>',
      '<p>Follow-up explanation.</p>',
      '<p><a href="/files/report.pdf">Download full report</a></p>',
    ].join('');
    const converter = new HtmlBodyConverter();

    const result = converter.convert(html);

    assert.equal(result.mode, 'sections');
    assert.equal(result.sections.length, 2);
    assert.match(result.sections[0].text, /Opening overview/);
    assert.deepEqual(result.sections[0].image, { src: '/media/diagram.png', alt: 'Architecture diagram' });
    assert.match(result.sections[1].text, /Follow-up explanation/);
    assert.deepEqual(result.sections[1].file, { src: '/files/report.pdf' });
    assert.deepEqual(result.losses, []);
  });

  it('reports tables and interactive widgets as losses without dropping surrounding text', () => {
    const html = [
      '<p>Before table.</p>',
      '<table><tr><th>Quarter</th><th>Total</th></tr><tr><td>Q1</td><td>10</td></tr></table>',
      '<iframe src="https://maps.example.org/embed"></iframe>',
      '<p>After widget.</p>',
    ].join('');
    const converter = new HtmlBodyConverter();

    const result = converter.convert(html);

    assert.equal(result.mode, 'rich-text');
    assert.match(result.value, /Before table/);
    assert.match(result.value, /After widget/);
    assert.equal(result.losses.length, 2);
    assert.equal(result.losses.some((loss) => loss.kind === 'table'), true);
    assert.equal(result.losses.some((loss) => loss.kind === 'interactive-widget'), true);
  });

  it('groups consecutive top-level text and inline phrasing nodes into a single paragraph preserving links and emphasis', () => {
    const html = 'Read the <a href="https://example.org/guide">full guide</a> and <strong>apply</strong> <em>each</em> rule.<br>Next line.';
    const converter = new HtmlBodyConverter();

    const result = converter.convert(html);

    assert.equal(result.mode, 'rich-text');
    assert.equal(
      result.value,
      '<p>Read the <a href="https://example.org/guide">full guide</a> and <strong>apply</strong> <em>each</em> rule.<br>Next line.</p>',
    );
    assert.deepEqual(result.losses, []);
  });

  it('omits empty text and empty image alt in sections and strips non-allowlisted HTML attributes while keeping anchor href and title', () => {
    const html = [
      '<figure class="hero-img"><img src="/media/cover.jpg" alt=""></figure>',
      '<p class="lead" id="p1" style="color:red" data-track="yes">Visit <a href="https://example.org/docs" title="Docs" class="btn" target="_blank">our docs</a> <strong class="hi">now</strong>.</p>',
    ].join('');
    const converter = new HtmlBodyConverter();

    const result = converter.convert(html);

    assert.equal(result.mode, 'sections');
    assert.equal(result.sections.length, 2);
    assert.equal('text' in result.sections[0], false);
    assert.deepEqual(result.sections[0].image, { src: '/media/cover.jpg' });
    assert.equal('alt' in result.sections[0].image, false);
    assert.equal(
      result.sections[1].text,
      '<p>Visit <a href="https://example.org/docs" title="Docs">our docs</a> <strong>now</strong>.</p>',
    );
  });
});

describe('FieldConverterRegistry', () => {
  it('converts scalar, media, date, url, boolean and list field kinds uniformly', () => {
    const registry = createDefaultFieldConverterRegistry();

    assert.equal(registry.convert({ kind: 'date' }, { value: 'April 10, 2026' }).value, '2026-04-10');
    assert.deepEqual(registry.convert({ kind: 'image' }, { src: '/media/hero.jpg', alt: '' }).value, { src: '/media/hero.jpg' });
    assert.equal(registry.convert({ kind: 'url' }, { value: 'Read more', href: 'https://example.org/guide' }).value, 'https://example.org/guide');
    assert.equal(registry.convert({ kind: 'boolean' }, { value: 'yes' }).value, true);
    assert.deepEqual(registry.convert({ kind: 'string-list' }, { value: 'Design, Testing' }).value, ['Design', 'Testing']);
    assert.equal(registry.convert({ kind: 'string' }, undefined).value, undefined);
  });

  it('allows registering or overriding a field converter without modifying ItemDocumentAssembler', () => {
    const registry = createDefaultFieldConverterRegistry();
    registry.register('currency', (slot) => ({ value: Number(String(slot.value).replace(/[^0-9.]/g, '')), losses: [] }));

    const converted = registry.convert({ kind: 'currency' }, { value: '$49.50' });

    assert.equal(converted.value, 49.5);
    assert.deepEqual(converted.losses, []);
  });
});
