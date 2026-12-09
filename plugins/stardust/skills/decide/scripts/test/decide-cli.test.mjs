import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '..', 'decide.mjs');

function runCli(args, cwd) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
  });
}

describe('decide.mjs CLI router', () => {
  it('prints usage and exits 0 on --help without writing to cwd', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'decide-help-'));
    try {
      const result = runCli(['--help'], cwd);

      assert.equal(result.status, 0);
      assert.match(result.stdout, /Usage:/);
      assert.match(result.stdout, /facts/);
      assert.match(result.stdout, /measure/);
      assert.match(result.stdout, /record/);
      assert.match(result.stdout, /check/);
      assert.match(result.stdout, /check-views/);
      assert.match(result.stdout, /publish/);
      assert.match(result.stdout, /--profile/);
      assert.match(result.stdout, /--store-url/);
      assert.equal(result.stdout.includes('score'), false);
      assert.deepEqual(readdirSync(cwd), []);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('prints subcommand help on <subcommand> --help and exits 0', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'decide-subhelp-'));
    try {
      const result = runCli(['publish', '--help'], cwd);

      assert.equal(result.status, 0);
      assert.match(result.stdout, /Usage:.*publish/);
      assert.match(result.stdout, /--dry-run/);
      assert.match(result.stdout, /--write/);
      assert.match(result.stdout, /--site/);
      assert.match(result.stdout, /--repo/);
      assert.match(result.stdout, /--host-rewrite/);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('prints check-views help without reading or writing artifacts', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'decide-views-help-'));
    try {
      const result = runCli(['check-views', '--help'], cwd);

      assert.equal(result.status, 0);
      assert.match(result.stdout, /Usage:.*check-views/);
      assert.match(result.stdout, /views\.json/);
      assert.match(result.stdout, /does not independently verify/);
      assert.deepEqual(readdirSync(cwd), []);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('checks published view bindings and rejects a route that changes the source path', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'decide-check-views-'));
    const decideDir = join(cwd, 'stardust', 'decide');
    const documentDir = join(decideDir, 'content', 'event');
    mkdirSync(documentDir, { recursive: true });
    const writeJson = (path, value) => writeFileSync(path, JSON.stringify(value));
    try {
      writeJson(join(decideDir, 'facts.json'), {
        pages: [{ slug: 'events', url: 'https://source.example/events' }],
        units: [{ unitId: 'events:item1', pageSlug: 'events', pageUrl: 'https://source.example/events', kind: 'repeated-item' }],
        hints: { listingSignals: [{ pageSlug: 'events' }] },
      });
      writeJson(join(decideDir, 'manifest.json'), {
        schemas: [{ typeName: 'event', valid: true }],
        documents: [{ typeName: 'event', pluralName: 'events', slug: 'spring-workshop', valid: true }],
      });
      writeJson(join(documentDir, 'spring-workshop.json'), { data: {} });
      writeJson(join(documentDir, 'spring-workshop.meta.json'), { unitIds: ['events:item1'] });
      const viewsPath = join(decideDir, 'views.json');
      writeJson(viewsPath, {
        _provenance: { stage: 'integrate' },
        listings: [{
          sourcePageSlug: 'events', sourcePageUrl: 'https://source.example/events',
          outputUrl: 'https://preview.example/events', implementationRefs: ['scripts/events.js'],
          items: [{ typeName: 'event', slug: 'spring-workshop', documentPath: '/structured-content/events/spring-workshop.html' }],
          checks: { pageRendered: true, renderedItemCount: 1, linksResolve: true, evidence: ['browser check'] },
        }],
        details: [],
      });

      const valid = runCli(['check-views'], cwd);
      assert.equal(valid.status, 0, valid.stderr);
      assert.match(valid.stdout, /valid documents=1 listings=1/);

      const views = JSON.parse(readFileSync(viewsPath, 'utf8'));
      views.listings[0].outputUrl = 'https://preview.example/new-path';
      writeJson(viewsPath, views);
      const invalid = runCli(['check-views'], cwd);
      assert.equal(invalid.status, 1);
      assert.match(invalid.stderr, /preserve the source path/);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('rejects conflicting --site and --repo values on publish', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'decide-site-alias-'));
    try {
      const result = runCli(['publish', '--org', 'example-org', '--repo', 'site-a', '--site', 'site-b'], cwd);

      assert.equal(result.status, 2);
      assert.match(result.stderr, /--site.*--repo|--repo.*--site/i);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('accepts --site as an alias for --repo on publish dry-run', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'decide-site-dryrun-'));
    try {
      const decideDir = join(cwd, 'stardust', 'decide');
      mkdirSync(decideDir, { recursive: true });
      writeFileSync(
        join(decideDir, 'manifest.json'),
        JSON.stringify({ schemas: [], documents: [] }),
      );

      const result = runCli(['publish', '--org', 'example-org', '--site', 'example-site', '--dry-run'], cwd);

      assert.equal(result.status, 0, result.stderr);
      const output = JSON.parse(result.stdout);
      assert.equal(output.mode, 'dry-run');
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('exits 2 with usage error on unknown subcommand', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'decide-unknown-'));
    try {
      const result = runCli(['unknown-cmd'], cwd);

      assert.equal(result.status, 2);
      assert.match(result.stderr, /unknown command/i);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('exits 2 when a value flag is followed by another flag', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'decide-flag-'));
    try {
      const result = runCli(['facts', '--dir', '--live'], cwd);

      assert.equal(result.status, 2);
      assert.match(result.stderr, /--dir needs a value/);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('runs facts subcommand on a capture and writes stardust/decide/facts.json', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'decide-facts-cli-'));
    try {
      const pagesDir = join(cwd, 'stardust', 'current', 'pages');
      mkdirSync(pagesDir, { recursive: true });
      writeFileSync(
        join(pagesDir, 'events.json'),
        JSON.stringify({ slug: 'events', url: 'https://example.org/events', title: 'Events' }),
      );
      writeFileSync(
        join(pagesDir, 'events.html'),
        '<main><ul class="cards"><li><h3>Event A</h3><p>First</p></li><li><h3>Event B</h3><p>Second</p></li></ul></main>',
      );

      const result = runCli(['facts'], cwd);

      assert.equal(result.status, 0, result.stderr);
      const written = JSON.parse(readFileSync(join(cwd, 'stardust', 'decide', 'facts.json'), 'utf8'));
      assert.equal(written._provenance.stage, 'facts');
      assert.equal(written.units.length, 2);
      assert.equal(written.runtime.status, 'unknown');
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('runs facts -> measure -> record -> check end-to-end on synthetic fixtures with transparent report ledger', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'decide-e2e-cli-'));
    try {
      const pagesDir = join(cwd, 'stardust', 'current', 'pages');
      mkdirSync(pagesDir, { recursive: true });
      writeFileSync(
        join(pagesDir, 'events.json'),
        JSON.stringify({ slug: 'events', url: 'https://example.org/events', title: 'Events' }),
      );
      writeFileSync(
        join(pagesDir, 'events.html'),
        `<main><ul class="cards">
          <li class="event-card"><h3>Spring Workshop</h3><time datetime="2026-04-10">Apr 10</time></li>
          <li class="event-card"><h3>Summer Summit</h3><time datetime="2026-07-15">Jul 15</time></li>
          <li class="event-card"><h3>Autumn Clinic</h3><time datetime="2026-10-05">Oct 5</time></li>
        </ul></main>`,
      );

      assert.equal(runCli(['facts'], cwd).status, 0);
      const facts = JSON.parse(readFileSync(join(cwd, 'stardust', 'decide', 'facts.json'), 'utf8'));
      const firstEvidence = facts.evidence[0].id;
      const unitIds = facts.units.map((unit) => unit.unitId);

      writeFileSync(
        join(cwd, 'stardust', 'decide', 'groups.json'),
        JSON.stringify({
          candidates: [{ candidateId: 'cand-events', unitIds, evidenceIds: [firstEvidence] }],
          sameItemMatches: [],
        }),
      );
      assert.equal(runCli(['measure'], cwd).status, 0);

      writeFileSync(
        join(cwd, 'stardust', 'decide', 'proposal.json'),
        JSON.stringify({
          candidates: [
            {
              candidateId: 'cand-events',
              answers: {
                authoredOnSite: {
                  value: 'yes',
                  evidenceIds: [firstEvidence],
                  alternatives: [{ choice: 'no', reasonAgainst: 'Static authored markup' }],
                },
                contentRole: {
                  value: 'thing',
                  evidenceIds: [firstEvidence],
                  alternatives: [{ choice: 'layout', reasonAgainst: 'Dated events' }],
                },
                policyExclusion: {
                  value: 'none',
                  evidenceIds: [firstEvidence],
                  alternatives: [{ choice: 'legal-text', reasonAgainst: 'Public workshop list' }],
                },
                typeNaming: {
                  singular: 'event',
                  plural: 'events',
                  title: 'Event',
                  schemaOrgType: 'Event',
                  evidenceIds: [firstEvidence],
                  alternatives: [{ choice: 'workshop', reasonAgainst: 'Page title is Events' }],
                },
              },
              fields: [
                {
                  slotId: 'heading',
                  key: 'title',
                  title: 'Title',
                  kind: 'string',
                  required: true,
                  evidenceIds: [firstEvidence],
                  alternatives: [{ choice: 'long-text', reasonAgainst: 'Short title' }],
                },
                {
                  slotId: 'date',
                  key: 'event-date',
                  title: 'Event Date',
                  kind: 'date',
                  required: true,
                  evidenceIds: [firstEvidence],
                  alternatives: [{ choice: 'string', reasonAgainst: 'ISO date values' }],
                },
              ],
            },
          ],
        }),
      );
      const recordResult = runCli(['record', '--profile', 'structured-content'], cwd);
      assert.equal(recordResult.status, 0, recordResult.stderr);
      const decisions = JSON.parse(readFileSync(join(cwd, 'stardust', 'decide', 'decisions.json'), 'utf8'));
      const manifest = JSON.parse(readFileSync(join(cwd, 'stardust', 'decide', 'manifest.json'), 'utf8'));
      assert.equal(decisions.candidates[0].classification, 'structured-content');
      assert.equal(decisions.candidates[0].ruleTrace.length, 4);
      assert.equal(manifest.schemas[0].validationSource, 'unavailable');

      const checkResult = runCli(['check'], cwd);
      assert.equal(checkResult.status, 0, checkResult.stderr);
      const report = readFileSync(join(cwd, 'stardust', 'decide', 'report.md'), 'utf8');
      assert.match(report, /## Candidate decisions/);
      assert.match(report, /### cand-events/);
      assert.match(report, /#### Rule check chain/);
      assert.match(report, /#### Promoted and skipped slots/);
      assert.match(report, /#### Evaluator history/);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});
