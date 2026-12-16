import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkMarkdown } from './check-workflow-endpoints.mjs';

test('a fenced curl POST to the stale endpoint is a finding', () => {
  const text = [
    '## Start a Test Workflow via API',
    '',
    '```bash',
    'curl -u admin:admin -X POST \\',
    '  "http://localhost:4502/api/workflow/instances" \\',
    '  -d "model=/var/workflow/models/my-workflow"',
    '```',
  ].join('\n');
  const findings = checkMarkdown(text, 'guide.md');
  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, 5);
});

test('the corrected endpoint is not a finding', () => {
  const text = [
    '```bash',
    '# POST to /var/workflow/instances — NOT /api/workflow/instances (posting there',
    '# writes stray JCR nodes and returns a misleading 2xx).',
    'curl -u admin:admin -X POST \\',
    '  "http://localhost:4502/var/workflow/instances" \\',
    '  --data-urlencode "payload=/content/test-page"',
    '```',
  ].join('\n');
  assert.deepEqual(checkMarkdown(text, 'guide.md'), []);
});

test('prose warnings outside fences stay allowed', () => {
  const text = [
    'Do **not** POST to `/api/workflow/instances` — no workflow servlet is mounted there.',
  ].join('\n');
  assert.deepEqual(checkMarkdown(text, 'SKILL.md'), []);
});

test('an unfenced mention of the stale path is not a finding', () => {
  const text = 'The old docs used /api/workflow/instances by mistake.';
  assert.deepEqual(checkMarkdown(text, 'notes.md'), []);
});
