import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { auditMigration } from '../migration-accuracy.mjs';

const origin = 'https://source.example';
const base = 'https://destination.example';
const src = (p) => origin + p;
const source = (p, fields) => ({ url: src(p), status: 200, html: true, ...fields });
const page = (p, path = p) => ({ slug: path, path, source: { sourceUrl: src(p) } });
const ok = { status: 200, html: true };
const checks = Object.fromEntries(['content', 'links', 'visual', 'metadata'].map((name) => [name, { passed: 1, total: 1, evidence: 'pair results' }]));

test('joins query routes and separates missing, redirects, exclusions, aliases, and unknowns', async () => {
  const inventory = { version: 1, origin, pages: [
    source('/list?page=2', { fragments: ['#item'] }), source('/absent'), source('/mapped'),
    source('/handoff'), source('/excluded'), source('/alias', { status: 301, redirectTo: src('/mapped') }),
    source('/forbidden', { status: 403 }), source('/unmapped'), source('/unexpected'), source('/asset'),
  ] };
  const seen = [];
  const result = await auditMigration({ inventory, base, pages: [page('/list?page=2', '/listing'), page('/absent'), page('/unexpected'), page('/asset')],
    evidence: { routes: {
      [src('/mapped')]: { kind: 'redirect', target: '/new' },
      [src('/handoff')]: { kind: 'handoff', target: 'https://handoff.example/' },
      [src('/excluded')]: { kind: 'exclude', reason: 'outside scope' },
    }, checks: { [src('/list?page=2')]: checks, [src('/mapped')]: checks, [src('/absent')]: checks } },
    read: async (url) => {
      assert.equal(new URL(url).origin, base);
      seen.push(url);
      const { pathname } = new URL(url);
      if (pathname === '/absent') return { status: 404 };
      if (pathname === '/asset') return { status: 200, html: false };
      if (pathname === '/mapped' || pathname === '/unexpected') return { status: 301, location: '/new' };
      if (pathname === '/handoff') return { status: 302, location: 'https://handoff.example/' };
      return ok;
    } });
  assert.deepEqual(result.counts, { delivered: 1, missing: 1, redirected: 1, handoff: 1, excluded: 1, 'source-alias': 1,
    'source-unverified': 1, unmapped: 1, 'unexpected-redirect': 1, 'non-html': 1 });
  assert.equal(result.routeAudit, 'blocked');
  assert.equal(result.overall, null);
  assert.equal(result.facets.routes.expected, 7);
  assert.equal(result.facets.visual.assessedPages, 2);
  assert.equal(result.facets.visual.eligiblePages, 2);
  assert.ok(seen.includes(`${base}/listing?page=2`));
  assert.ok(!seen.some((url) => url.endsWith('/alias')));
  assert.deepEqual(result.rows[0].source.fragments, ['#item']);
});

test('weights measured facets, keeps missing evidence null, and blocks critical failures', async () => {
  const input = { inventory: { version: 1, origin, pages: [source('/page')] }, base, pages: [page('/page')], read: async () => ok };
  const measured = await auditMigration({ ...input, evidence: { checks: { [src('/page')]: { ...checks, visual: { ...checks.visual, passed: 0, criticalFailures: 1 } } } } });
  assert.equal(measured.overall, 85);
  assert.equal(measured.routeAudit, 'blocked');
  const unknown = await auditMigration(input);
  assert.equal(unknown.routeAudit, 'pass');
  assert.equal(unknown.overall, null);
  assert.equal(unknown.facets.visual.score, null);
  const frontier = await auditMigration({ ...input, inventory: { ...input.inventory, frontier: 1 } });
  assert.equal(frontier.routeAudit, 'incomplete');
  await assert.rejects(auditMigration({ ...input, evidence: { routes: { [src('/page')]: { kind: 'move', path: '//outside.example/' } } } }), /same-origin/);
});

test('--help answers without input files', () => {
  const script = fileURLToPath(new URL('../migration-accuracy.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script, '--help'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /--inventory/);
});
