import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const { vendors } = JSON.parse(readFileSync(join(__dirname, '..', 'vendors.json'), 'utf8'));

function classify(url) {
  return vendors.find((v) => new RegExp(v.match, 'i').test(url)) || null;
}

describe('vendors.json CMS utility rules', () => {
  it('classifies known non-functional WordPress utilities as class "-"', () => {
    for (const u of [
      'https://example.com/wp-includes/js/jquery/jquery-migrate.min.js',
      'https://example.com/wp-includes/js/wp-emoji-release.min.js',
      'https://example.com/wp-content/plugins/wp-rocket/assets/js/lazyload.min.js',
      'https://example.com/wp-content/plugins/wordpress-seo/js/dist/schema.js',
    ]) {
      const hit = classify(u);
      assert.ok(hit, `expected match for ${u}`);
      assert.equal(hit.class, '-', `expected class "-" for ${u}`);
    }
  });

  it('does not blanket-match unknown wp-content themes or plugins', () => {
    for (const u of [
      'https://example.com/wp-content/plugins/custom-loan-calculator/app.js',
      'https://example.com/wp-content/themes/acme/assets/interactive-map.js',
    ]) {
      assert.equal(classify(u), null, `expected null (inspect) for ${u}`);
    }
  });
});
