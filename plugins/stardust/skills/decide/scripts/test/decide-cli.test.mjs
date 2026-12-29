import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runCli as runCliInProcess } from '../decide.mjs';
import { ANSWER_VALUES, POLICY_EXCLUSIONS, PROFILE_NAME } from '../profiles/structured/constants.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '..', 'decide.mjs');

function buildIsolatedTestEnv(extraEnv = {}) {
  const env = { ...process.env, ...extraEnv };
  if (!('DA_TOKEN' in extraEnv)) {
    delete env.DA_TOKEN;
  }
  if (!('ADOBE_IMS_TOKEN_FILE' in extraEnv)) {
    delete env.ADOBE_IMS_TOKEN_FILE;
  }
  return env;
}

function runCli(args, cwd, env = buildIsolatedTestEnv()) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    env,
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
      assert.match(result.stdout, /--layout/);
      assert.match(result.stdout, /--content-root/);
      assert.match(result.stdout, /--host-rewrite/);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('exits 2 on invalid --layout value for publish', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'decide-invalid-layout-'));
    try {
      const result = runCli(['publish', '--layout', 'legacy'], cwd);

      assert.equal(result.status, 2);
      assert.match(result.stderr, /invalid --layout/i);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('plans native JSON paths under contentRoot with Helix 6 editor.path on publish --layout native --dry-run', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'decide-native-dryrun-'));
    try {
      const decideDir = join(cwd, 'stardust', 'decide');
      const schemasDir = join(decideDir, 'schemas');
      const docsDir = join(decideDir, 'content', 'event');
      mkdirSync(schemasDir, { recursive: true });
      mkdirSync(docsDir, { recursive: true });
      writeFileSync(join(schemasDir, 'event.json'), JSON.stringify({ type: 'object', title: 'Event' }));
      writeFileSync(
        join(docsDir, 'spring-workshop.json'),
        JSON.stringify({ metadata: { schemaName: 'event', title: 'Spring Workshop' }, data: { title: 'Spring Workshop' } }),
      );
      writeFileSync(
        join(decideDir, 'manifest.json'),
        JSON.stringify({
          schemas: [{ schemaName: 'event', pluralName: 'events', path: 'stardust/decide/schemas/event.json', valid: true }],
          documents: [{
            schemaName: 'event',
            pluralName: 'events',
            documentName: 'spring-workshop',
            path: 'stardust/decide/content/event/spring-workshop.json',
            valid: true,
          }],
        }),
      );

      const result = runCli(
        ['publish', '--org', 'example-org', '--repo', 'example-repo', '--layout', 'native', '--content-root', 'records', '--dry-run'],
        cwd,
      );

      assert.equal(result.status, 0, result.stderr);
      const output = JSON.parse(result.stdout);
      assert.equal(output.mode, 'dry-run');
      assert.equal(output.layout, 'native');
      assert.deepEqual(output.configUpdate, {
        url: 'https://api.aem.live/example-org/sites/example-repo/config/editor/da.json',
        key: 'editor.path',
        value: '/example-org/example-repo/records=https://da.live/form#',
      });
      assert.deepEqual(output.uploads, [
        {
          kind: 'schema',
          schemaName: 'event',
          sourcePath: 'stardust/decide/schemas/event.json',
          targetPath: '/.da/forms/schemas/event.json',
        },
        {
          kind: 'document',
          schemaName: 'event',
          sourcePath: 'stardust/decide/content/event/spring-workshop.json',
          targetPath: '/records/events/spring-workshop.json',
        },
      ]);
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

  it('accepts --site as an alias for --repo and --content-root on publish dry-run without writing published.json', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'decide-site-dryrun-'));
    try {
      const decideDir = join(cwd, 'stardust', 'decide');
      mkdirSync(decideDir, { recursive: true });
      writeFileSync(
        join(decideDir, 'manifest.json'),
        JSON.stringify({ schemas: [], documents: [] }),
      );

      const result = runCli(
        ['publish', '--org', 'example-org', '--site', 'example-site', '--content-root', 'records', '--dry-run'],
        cwd,
      );

      assert.equal(result.status, 0, result.stderr);
      const output = JSON.parse(result.stdout);
      assert.equal(output.mode, 'dry-run');
      assert.equal(output.configUpdate.value, '/example-org/example-site/records=https://da.live/form#');
      assert.equal(existsSync(join(decideDir, 'published.json')), false);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('persists stardust/decide/published.json with provenance on publish --write', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'decide-publish-write-'));
    const server = createServer((req, res) => {
      if (req.method === 'GET' && req.url.includes('/config/')) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end('{}');
    });
    await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
    const { port } = server.address();
    try {
      const decideDir = join(cwd, 'stardust', 'decide');
      const schemasDir = join(decideDir, 'schemas');
      mkdirSync(schemasDir, { recursive: true });
      writeFileSync(
        join(schemasDir, 'event.json'),
        JSON.stringify({ type: 'object', title: 'Event' }),
      );
      writeFileSync(
        join(decideDir, 'manifest.json'),
        JSON.stringify({
          schemas: [{ schemaName: 'event', pluralName: 'events', path: 'stardust/decide/schemas/event.json', valid: true }],
          documents: [],
        }),
      );

      const previousToken = process.env.TEST_DA_TOKEN;
      process.env.TEST_DA_TOKEN = 'test-token';
      let stdout = '';
      let stderr = '';
      let exitCode;
      try {
        exitCode = await runCliInProcess(
          [
            'publish',
            '--dir', join(cwd, 'stardust'),
            '--org', 'example-org',
            '--repo', 'example-repo',
            '--layout', 'prefixed',
            '--write',
            '--admin-url', `http://127.0.0.1:${port}`,
            '--token-env', 'TEST_DA_TOKEN',
          ],
          {
            stdout: { write: (chunk) => { stdout += chunk; } },
            stderr: { write: (chunk) => { stderr += chunk; } },
          },
        );
      } finally {
        if (previousToken === undefined) {
          delete process.env.TEST_DA_TOKEN;
        } else {
          process.env.TEST_DA_TOKEN = previousToken;
        }
      }

      assert.equal(exitCode, 0, stderr);
      assert.equal(JSON.parse(stdout).mode, 'write');
      const published = JSON.parse(readFileSync(join(decideDir, 'published.json'), 'utf8'));
      assert.equal(published._provenance.stage, 'publish');
      assert.equal(published.mode, 'write');
      assert.equal(published.failedCount, 0);
      assert.deepEqual(published.uploads[0], {
        kind: 'schema',
        schemaName: 'event',
        sourcePath: 'stardust/decide/schemas/event.json',
        targetPath: '/.da/forms/schemas/event.html',
        ok: true,
        status: 201,
      });
    } finally {
      server.close();
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('auto-detects Helix 6 via ping header and uploads raw JSON to api.aem.live on publish --write', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'decide-publish-native-write-'));
    const requests = [];
    const server = createServer((req, res) => {
      const chunks = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        requests.push({
          method: req.method,
          url: req.url,
          contentType: req.headers['content-type'],
          auth: req.headers.authorization,
          contentAuth: req.headers['x-content-source-authorization'],
          body: Buffer.concat(chunks).toString('utf8'),
        });
        if (req.url.startsWith('/ping/')) {
          res.writeHead(200, { 'x-api-upgrade-available': 'true' });
          res.end();
          return;
        }
        if (req.method === 'GET' && req.url.endsWith('/config/editor/da.json')) {
          res.writeHead(404);
          res.end();
          return;
        }
        res.writeHead(201, { 'content-type': 'application/json' });
        res.end('{}');
      });
    });
    await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
    const { port } = server.address();
    try {
      const decideDir = join(cwd, 'stardust', 'decide');
      const schemasDir = join(decideDir, 'schemas');
      const docsDir = join(decideDir, 'content', 'event');
      mkdirSync(schemasDir, { recursive: true });
      mkdirSync(docsDir, { recursive: true });
      writeFileSync(join(schemasDir, 'event.json'), JSON.stringify({ type: 'object', title: 'Event' }));
      writeFileSync(
        join(docsDir, 'spring-workshop.json'),
        JSON.stringify({ metadata: { schemaName: 'event', title: 'Spring Workshop' }, data: { title: 'Spring Workshop' } }),
      );
      writeFileSync(
        join(decideDir, 'manifest.json'),
        JSON.stringify({
          schemas: [{ schemaName: 'event', pluralName: 'events', path: 'stardust/decide/schemas/event.json', valid: true }],
          documents: [{
            schemaName: 'event',
            pluralName: 'events',
            documentName: 'spring-workshop',
            path: 'stardust/decide/content/event/spring-workshop.json',
            valid: true,
          }],
        }),
      );

      const previousToken = process.env.TEST_DA_TOKEN;
      process.env.TEST_DA_TOKEN = 'test-token';
      let stdout = '';
      let stderr = '';
      let exitCode;
      try {
        exitCode = await runCliInProcess(
          [
            'publish',
            '--dir', join(cwd, 'stardust'),
            '--org', 'example-org',
            '--repo', 'example-repo',
            '--write',
            '--hlx-url', `http://127.0.0.1:${port}`,
            '--aem-api-url', `http://127.0.0.1:${port}`,
            '--token-env', 'TEST_DA_TOKEN',
          ],
          {
            stdout: { write: (chunk) => { stdout += chunk; } },
            stderr: { write: (chunk) => { stderr += chunk; } },
          },
        );
      } finally {
        if (previousToken === undefined) {
          delete process.env.TEST_DA_TOKEN;
        } else {
          process.env.TEST_DA_TOKEN = previousToken;
        }
      }

      assert.equal(exitCode, 0, stderr);
      const output = JSON.parse(stdout);
      assert.equal(output.mode, 'write');
      assert.equal(output.layout, 'native');
      assert.equal(requests.length, 5);
      assert.equal(requests[0].method, 'GET');
      assert.equal(requests[0].url, '/ping/example-org/example-repo');
      assert.equal(requests[1].method, 'POST');
      assert.equal(requests[1].url, '/example-org/sites/example-repo/source/.da/forms/schemas/event.json');
      assert.equal(requests[1].contentType, 'application/json');
      assert.equal(requests[1].contentAuth, 'Bearer test-token');
      assert.deepEqual(JSON.parse(requests[1].body), { type: 'object', title: 'Event' });
      assert.equal(requests[2].method, 'POST');
      assert.equal(requests[2].url, `/example-org/sites/example-repo/source/${PROFILE_NAME}/events/spring-workshop.json`);
      assert.equal(requests[2].contentType, 'application/json');
      assert.equal(requests[3].method, 'GET');
      assert.equal(requests[3].url, '/example-org/sites/example-repo/config/editor/da.json');
      assert.equal(requests[4].method, 'POST');
      assert.equal(requests[4].url, '/example-org/sites/example-repo/config/editor/da.json');
      assert.equal(requests[4].contentType, 'application/json');
      assert.deepEqual(JSON.parse(requests[4].body), {
        data: [{ key: 'editor.path', value: `/example-org/example-repo/${PROFILE_NAME}=https://da.live/form#` }],
      });
      const published = JSON.parse(readFileSync(join(decideDir, 'published.json'), 'utf8'));
      assert.equal(published.layout, 'native');
      assert.equal(published.configUpdate.ok, true);
      assert.equal(published.failedCount, 0);
    } finally {
      server.close();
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

  it('runs facts -> measure -> record -> check end-to-end on synthetic fixtures with decision report', () => {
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
                schemaAlignment: {
                  value: ANSWER_VALUES.YES,
                  evidenceIds: [firstEvidence],
                  alternatives: [{ choice: ANSWER_VALUES.NO, reasonAgainst: 'Every card shares title and date' }],
                },
                policyExclusion: {
                  value: POLICY_EXCLUSIONS.NONE,
                  evidenceIds: [firstEvidence],
                  alternatives: [{ choice: POLICY_EXCLUSIONS.REGULATED_PII, reasonAgainst: 'Public workshop list' }],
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
      const recordResult = runCli(['record', '--profile', PROFILE_NAME], cwd);
      assert.equal(recordResult.status, 0, recordResult.stderr);
      const decisions = JSON.parse(readFileSync(join(cwd, 'stardust', 'decide', 'decisions.json'), 'utf8'));
      const manifest = JSON.parse(readFileSync(join(cwd, 'stardust', 'decide', 'manifest.json'), 'utf8'));
      assert.equal(decisions.candidates[0].classification, PROFILE_NAME);
      assert.equal(decisions.candidates[0].ruleTrace.length, 5);
      assert.equal(manifest.schemas[0].schemaName, 'event');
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
