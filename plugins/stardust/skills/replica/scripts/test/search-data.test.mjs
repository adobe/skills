#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/** The data for search engines, live against ours: the comparison from files, then one check of a page whose script builds it (real Chrome, skipped without).   node test/search-data.test.mjs */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { siteFixture } from './lib/check-fixture.mjs';
import { capturedKinds, dataRepairs, kindsIn } from '../search-data.mjs';

let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${String(e.message).slice(0, 1200)}`); } };
const graph = (...nodes) => JSON.stringify({ '@context': 'https://schema.org', '@graph': nodes }); const node = (type, more = {}) => ({ '@type': type, ...more });

check('kinds: of a graph, a list or one thing; another name of the same is the same; helpers and what stands inside are none', () => {
  assert.deepEqual(kindsIn([graph(node('BlogPosting', { url: '/a', author: node('Person') }), node('Person'), node(['WebPage', 'FAQPage'])), JSON.stringify([node('NGO')]), JSON.stringify(node('http://schema.org/Recipe'))]), { kinds: ['Article', 'FAQPage', 'Organization', 'Recipe', 'WebPage'], own: ['/a'], unreadable: 0 });
  assert.equal(kindsIn(['{ no']).unreadable, 1); assert.deepEqual(capturedKinds(`<script type="application/ld+json" id="x">${graph(node('Event'))}</script><script>var a = 1</script>`).kinds, ['Event']);
});
check('one line for all pages that lack the same; none without a read, without live data, or when ours has it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'search-data-')); const live = (slug, ...nodes) => writeFileSync(join(dir, `${slug}.html`), nodes.length ? `<script type="application/ld+json">${graph(...nodes)}</script>` : '<p>none</p>'); const row = (slug, ...texts) => ({ slug, path: `/${slug}`, widths: { 360: {}, 1440: { data: kindsIn(texts) } } });
  for (const s of ['a', 'b', 'c', 'd']) live(s, node('Article'), node('BreadcrumbList')); live('e');
  const of = (...rows) => dataRepairs(rows, dir).map((d) => d.line); assert.deepEqual(of(row('a'), row('b'), row('c'), row('d')), ['4 pages (a, b, c, …) — data for search engines: the live page describes Article, BreadcrumbList, ours does not. One script builds it, SKILL.md']);
  assert.match(of(row('a', graph(node('BlogPosting'))))[0], /^a — .* describes BreadcrumbList, ours/); assert.deepEqual(of(row('a', graph(node('Article'), node('BreadcrumbList'))), row('e'), row('gone'), { slug: 'b', path: '/b', widths: { 360: {} } }), []);
  assert.match(of(row('e', graph(node('WebPage', { url: 'https://old.test/e.html' }))))[0], /another address/); assert.deepEqual(of(row('e', graph(node('WebPage', { url: 'https://old.test/e' })))), []); assert.match(of(row('e', '{ no'))[0], /cannot be read/); rmSync(dir, { recursive: true, force: true });
});

if (failed) process.exit(1); // the site below ends the program with its own count

const block = (...nodes) => `<script type="application/ld+json">${graph(...nodes)}</script>`; let built = false;
const t = await siteFixture('search-data', { slugs: ['a'], css: 'body{margin:0;font:16px/1.4 sans-serif}\n', body: (p, side) => `<h1>One page of the village</h1><p>With a text of its own, long enough to be read.</p>${side === 'build' && built ? `<script>setTimeout(() => { const s = document.createElement('script'); s.type = 'application/ld+json'; s.textContent = ${JSON.stringify(graph(node('Article', { url: '/a' })))}; document.head.append(s); }, 100);</script>` : ''}` });
if (t) {
  t.put('stardust/current/pages/a.html', block(node('Article')));
  await t.check('the check names what is missing, and the page passes; built by a script it is there', async () => {
    let r = await t.freeze(); assert.equal(r.code, 0, r.out); r = await t.run(); assert.equal(r.code, 0, r.out); assert.match(r.out, /^REPAIR a — data for search engines: the live page describes Article/m); assert.equal(t.record('a').pass, true);
    built = true; t.put('content/a.html', '<main><div>a, changed</div></main>'); r = await t.run(); assert.equal(r.code, 0, r.out); assert.doesNotMatch(r.out, /REPAIR/); assert.deepEqual(t.record('a').data.kinds, ['Article']);
  });
  await t.end();
}
