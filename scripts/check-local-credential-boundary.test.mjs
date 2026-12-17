import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkMarkdown } from './check-local-credential-boundary.mjs';

const CAVEAT = '> `admin:admin` on `localhost` is for an isolated local AEM SDK only. Never use those credentials or direct repository writes on hosted AEM Cloud Service; use its supported hosted authentication and APIs.';

test('a fenced curl example without the caveat is a finding', () => {
  const text = [
    '## Start a Test Workflow via API',
    '',
    '```bash',
    'curl -u admin:admin -X POST \\',
    '  "http://localhost:4502/var/workflow/instances" \\',
    '  -d "model=/var/workflow/models/my-workflow"',
    '```',
  ].join('\n');
  const findings = checkMarkdown(text, 'guide.md');
  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, 3);
  assert.match(findings[0].detail, /without the local-SDK-only caveat/);
});

test('the caveat before the example clears it', () => {
  const text = [
    '## Start a Test Workflow via API',
    '',
    CAVEAT,
    '',
    '```bash',
    'curl -u admin:admin -X POST \\',
    '  "http://localhost:4502/var/workflow/instances"',
    '```',
  ].join('\n');
  assert.deepEqual(checkMarkdown(text, 'guide.md'), []);
});

test('a caveat after the example does not clear it', () => {
  const text = [
    '```bash',
    'curl -u admin:admin "http://localhost:4502/var/workflow/instances.json"',
    '```',
    '',
    CAVEAT,
  ].join('\n');
  assert.equal(checkMarkdown(text, 'guide.md').length, 1);
});

test('a caveat in an earlier section does not cover a later section', () => {
  const text = [
    '## Verify Deployment',
    '',
    CAVEAT,
    '',
    '```bash',
    'curl -u admin:admin "http://localhost:4502/system/console/bundles/x.json"',
    '```',
    '',
    '## Start a Test Workflow via API',
    '',
    '```bash',
    'curl -u admin:admin -X POST "http://localhost:4502/var/workflow/instances"',
    '```',
  ].join('\n');
  const findings = checkMarkdown(text, 'guide.md');
  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, 11);
});

test('comment-only blocks stay allowed', () => {
  const text = [
    '```bash',
    '# admin:admin on localhost is fine here, it is only a note.',
    '# localhost:4502 serves the local SDK.',
    '```',
  ].join('\n');
  assert.deepEqual(checkMarkdown(text, 'guide.md'), []);
});

test('a mixed block with a real command and a comment is a finding', () => {
  const text = [
    '```bash',
    '# admin:admin works on the local SDK.',
    'curl -u admin:admin "http://localhost:4502/var/workflow/instances.json"',
    '```',
  ].join('\n');
  assert.equal(checkMarkdown(text, 'guide.md').length, 1);
});

test('an example without admin:admin stays allowed', () => {
  const text = [
    '```bash',
    'curl "http://localhost:4502/var/workflow/instances.json"',
    '```',
  ].join('\n');
  assert.deepEqual(checkMarkdown(text, 'guide.md'), []);
});

test('an example without localhost stays allowed', () => {
  const text = [
    '```bash',
    'curl -u admin:admin "https://author.example.com/libs/cq/workflow/admin/console/content/models.json"',
    '```',
  ].join('\n');
  assert.deepEqual(checkMarkdown(text, 'guide.md'), []);
});

test('prose mentioning the credentials outside fences stays allowed', () => {
  const text = [
    '| Local SDK examples | `admin:admin` + `localhost` is only for an isolated local AEM SDK. |',
    'The default `admin:admin` on `localhost` never applies to hosted Cloud.',
  ].join('\n');
  assert.deepEqual(checkMarkdown(text, 'SKILL.md'), []);
});

test('a blockquoted fenced example without the caveat is a finding', () => {
  const text = [
    '> ```bash',
    '> curl -u admin:admin "http://localhost:4502/var/workflow/instances.json"',
    '> ```',
  ].join('\n');
  const findings = checkMarkdown(text, 'guide.md');
  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, 1);
});

test('a shorter or different fence marker does not close the block', () => {
  const text = [
    '````bash',
    '```',
    '~~~',
    'curl -u admin:admin "http://localhost:4502/var/workflow/instances.json"',
    '````',
  ].join('\n');
  const findings = checkMarkdown(text, 'guide.md');
  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, 1);
});

test('the scoped workflow-triggering guide.md passes with its section caveat', () => {
  const file = 'plugins/aem/cloud-service/skills/aem-workflow-cloud/workflow-triggering/guide.md';
  const text = readFileSync(join(process.cwd(), file), 'utf8');
  assert.deepEqual(checkMarkdown(text, file), []);
});
