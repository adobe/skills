'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SKILL_DIR = path.join(__dirname, '..');
const CODE_ASSESSMENT = path.join(SKILL_DIR, '..', 'code-assessment');

function markdownFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : markdownFiles(full);
    return entry.name.endsWith('.md') ? [full] : [];
  });
}

test('{code-assessment} is defined relative to the migration skill', () => {
  const skill = fs.readFileSync(path.join(SKILL_DIR, 'SKILL.md'), 'utf8');
  assert.match(skill, /\| \*\*`\{code-assessment\}`\*\* \| `\.\.\/code-assessment\/` \|/);
});

test('every {code-assessment} path in the migration skill exists', () => {
  const missing = [];
  for (const file of markdownFiles(SKILL_DIR)) {
    for (const [, rel] of fs.readFileSync(file, 'utf8').matchAll(/\{code-assessment\}\/([A-Za-z0-9_./-]*[A-Za-z0-9_/-])/g)) {
      if (!fs.existsSync(path.join(CODE_ASSESSMENT, rel))) missing.push(`${path.relative(SKILL_DIR, file)}: {code-assessment}/${rel}`);
    }
  }
  assert.deepStrictEqual(missing, []);
});
