// Checks that executable examples never POST to /api/workflow/instances. That endpoint
// has no workflow servlet: a POST there is swallowed by the Sling default POST servlet,
// writes a stray JCR node and returns a misleading 2xx without starting a workflow.
// The engine serves /var/workflow/instances only (see the workflow-triggering skill).
//
// A line counts as executable when it sits inside a fenced code block, is not a comment,
// and mentions /api/workflow/instances. Comment lines — including the intentional
// negative examples that warn "NOT /api/workflow/instances" — stay allowed; prose and
// headings outside fences stay allowed.
//
// Run from the repository root: node scripts/check-workflow-endpoints.mjs. It exits 1
// when a file contains an executable example on the stale endpoint.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { isMain } from './lib/is-main.mjs';

const ROOT = process.cwd();
const SKIP = new Set(['node_modules', '.git']);
const STALE = '/api/workflow/instances';

function walk(dir, found = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP.has(entry.name)) continue;
      walk(join(dir, entry.name), found);
    } else if (entry.name.endsWith('.md')) {
      found.push(join(dir, entry.name));
    }
  }
  return found;
}

// Returns findings: { file, line, detail }. Flags fenced non-comment lines that mention
// the stale endpoint. Comment lines are explanations (including negative examples).
export function checkMarkdown(text, file) {
  const findings = [];
  let fence = null;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const blockquote = line.match(/^(?:\s*> ?)+/);
    const quoteDepth = blockquote ? blockquote[0].split('>').length - 1 : 0;
    const markdownLine = line.slice(blockquote?.[0].length ?? 0).trimStart();
    if (fence && quoteDepth < fence.quoteDepth) fence = null;
    if (fence) {
      const closing = markdownLine.match(/^(`+|~+)\s*$/);
      if (closing && closing[1][0] === fence.marker && closing[1].length >= fence.length) {
        fence = null;
      }
      if (closing) continue;
    } else {
      const opening = markdownLine.match(/^(`{3,}|~{3,})/);
      if (opening) {
        fence = { marker: opening[1][0], length: opening[1].length, quoteDepth };
        continue;
      }
    }
    if (!fence || !line.includes(STALE)) continue;
    if (markdownLine.startsWith('#')) continue; // comment or negative example
    findings.push({ file, line: i + 1, detail: `example mentions the stale endpoint: ${line.trim().slice(0, 80)}` });
  }
  return findings;
}

export function checkWorkflowEndpoints(root = ROOT) {
  const findings = [];
  for (const dir of ['plugins', 'skills']) {
    const base = join(root, dir);
    if (!existsSync(base)) continue;
    for (const file of walk(base).sort()) {
      findings.push(...checkMarkdown(readFileSync(file, 'utf8'), relative(root, file)));
    }
  }
  return findings;
}

if (isMain(import.meta.url)) {
  const findings = checkWorkflowEndpoints();
  if (findings.length === 0) {
    console.log('check-workflow-endpoints: OK — no executable examples on /api/workflow/instances');
  } else {
    for (const f of findings) console.error(`${f.file}:${f.line}: ${f.detail}`);
    console.error(`check-workflow-endpoints: ${findings.length} finding(s)`);
    process.exit(1);
  }
}
