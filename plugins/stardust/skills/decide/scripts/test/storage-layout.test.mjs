import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PROFILE_NAME } from '../profiles/structured/constants.mjs';
import { NativeDaLayout, PrefixedDaLayout } from '../profiles/structured/adapters/storage-layout.mjs';

describe('PrefixedDaLayout', () => {
  it('derives default contentRoot, mediaScope and editor.path entry from PROFILE_NAME', () => {
    const layout = new PrefixedDaLayout();

    assert.equal(layout.contentRoot, PROFILE_NAME);
    assert.equal(layout.mediaScope, PROFILE_NAME);
    assert.equal(layout.buildSchemaPath('Event Notice'), '/.da/forms/schemas/event-notice.html');
    assert.equal(layout.buildDocumentPath('Events', 'Spring Workshop'), `/${PROFILE_NAME}/events/spring-workshop.html`);
    assert.equal(layout.buildAssetPath('cover-9-50.jpg'), `/media/${PROFILE_NAME}/cover-9-50.jpg`);
    assert.equal(
      layout.buildEditorPathEntry('example-org', 'example-repo'),
      `/example-org/example-repo/${PROFILE_NAME}=https://da.live/form#`,
    );
  });

  it('supports overriding contentRoot and mediaScope with normalized path segments', () => {
    const layout = new PrefixedDaLayout({
      contentRoot: '/Custom Data/Items/',
      mediaScope: 'Custom Media',
    });

    assert.equal(layout.buildDocumentPath('Events', 'Launch'), '/custom-data/items/events/launch.html');
    assert.equal(layout.buildAssetPath('hero.png'), '/media/custom-media/hero.png');
    assert.equal(
      layout.buildEditorPathEntry('example-org', 'example-repo'),
      '/example-org/example-repo/custom-data/items=https://da.live/form#',
    );
  });
});

describe('NativeDaLayout', () => {
  it('builds natural JSON paths without a wrapper folder and returns undefined for editor.path', () => {
    const layout = new NativeDaLayout();

    assert.equal(layout.buildSchemaPath('Event'), '/.da/forms/schemas/event.json');
    assert.equal(layout.buildDocumentPath('Events', 'Spring Workshop'), '/events/spring-workshop.json');
    assert.equal(layout.buildAssetPath('hero.png'), `/media/${PROFILE_NAME}/hero.png`);
    assert.equal(layout.buildEditorPathPrefix('example-org', 'example-repo'), undefined);
    assert.equal(layout.buildEditorPathEntry('example-org', 'example-repo'), undefined);
  });
});
