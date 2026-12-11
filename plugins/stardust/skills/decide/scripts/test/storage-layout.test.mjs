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
  it('uses default contentRoot for JSON document paths and editor.path so DA opens the form editor', () => {
    const layout = new NativeDaLayout();

    assert.equal(layout.contentRoot, PROFILE_NAME);
    assert.equal(layout.buildSchemaPath('Event'), '/.da/forms/schemas/event.json');
    assert.equal(layout.buildDocumentPath('Events', 'Spring Workshop'), `/${PROFILE_NAME}/events/spring-workshop.json`);
    assert.equal(layout.buildAssetPath('hero.png'), `/media/${PROFILE_NAME}/hero.png`);
    assert.equal(
      layout.buildEditorPathPrefix('example-org', 'example-repo'),
      `/example-org/example-repo/${PROFILE_NAME}=`,
    );
    assert.equal(
      layout.buildEditorPathEntry('example-org', 'example-repo'),
      `/example-org/example-repo/${PROFILE_NAME}=https://da.live/form#`,
    );
  });

  it('supports custom contentRoot and explicit empty contentRoot without editor.path', () => {
    const customLayout = new NativeDaLayout({ contentRoot: 'records' });
    const rootLayout = new NativeDaLayout({ contentRoot: '' });

    assert.equal(customLayout.buildDocumentPath('Events', 'Launch'), '/records/events/launch.json');
    assert.equal(
      customLayout.buildEditorPathEntry('example-org', 'example-repo'),
      '/example-org/example-repo/records=https://da.live/form#',
    );
    assert.equal(rootLayout.buildDocumentPath('Events', 'Launch'), '/events/launch.json');
    assert.equal(rootLayout.buildEditorPathPrefix('example-org', 'example-repo'), undefined);
    assert.equal(rootLayout.buildEditorPathEntry('example-org', 'example-repo'), undefined);
  });
});
