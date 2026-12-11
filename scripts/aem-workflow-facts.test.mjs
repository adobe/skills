import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';

const root = join(process.cwd(), 'plugins/aem/cloud-service/skills/aem-workflow');

function markdownFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? markdownFiles(path) : entry.name.endsWith('.md') ? [path] : [];
  });
}

test('AEM Cloud workflow docs use deployable launcher syntax', () => {
  for (const path of markdownFiles(root)) {
    const text = readFileSync(path, 'utf8');
    const rel = relative(process.cwd(), path);

    assert.doesNotMatch(text, /runModes="\[(?:author|publish)\]"/, `${rel}: use runModes="author" or "publish", not an array string`);
    assert.doesNotMatch(text, /property=[^,\n]+,value=[^,\n]+,type=/, `${rel}: use cq:type==publicationevent conditions, not property=value/type syntax`);
  }
});

test('AEM Cloud workflow docs never show an executable /api/workflow/instances POST', () => {
  for (const path of markdownFiles(root)) {
    const text = readFileSync(path, 'utf8');
    const rel = relative(process.cwd(), path);

    for (const line of text.split(/\r?\n/)) {
      const executableApiPost =
        /(?:curl\b|wget\b).*(?:-X\s*POST\b|\bPOST\b).*\/api\/workflow\/instances\b/i.test(line) ||
        /(?:-X\s*POST\b|\bPOST\b).*(?:curl\b|wget\b).*\/api\/workflow\/instances\b/i.test(line);
      assert.equal(executableApiPost, false, `${rel}: executable POST to /api/workflow/instances`);
    }
  }
});
