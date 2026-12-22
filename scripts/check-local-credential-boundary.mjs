// Checks that the Cloud Service workflow quick-start guides never present `admin:admin`
// with `localhost` as a standalone example without the local-SDK-only caveat next to it
// (#494, CS-11; asked for in the review of #1001). The default credentials and direct
// repository writes belong to an isolated local AEM SDK only; hosted AEM Cloud Service
// has its own supported authentication and APIs. The caveat is the one-line blockquote
// used across the guides:
//
//   > `admin:admin` on `localhost` is for an isolated local AEM SDK only. Never use those
//   credentials or direct repository writes on hosted AEM Cloud Service; use its supported
//   hosted authentication and APIs.
//
// A fenced code block counts as standalone when it is not a comment block, mentions
// `admin:admin` and `localhost`, and its own section carries no caveat blockquote. A
// caveat clears only the blocks after it within the same heading section: a caveat under
// one section must not cover readers who jump to the example of another (#1001 review).
// Comment lines stay allowed (they explain, they do not instruct) and so does prose
// outside fences. Only the quick-start guides and the triggering mechanisms reference are
// checked: the root `aem-workflow-cloud/SKILL.md` carries the constraint as a router line, and
// the nested `SKILL.md` files are left at their base state until the token-budget debt
// tracked in #1000 is paid. The nested guide.md files are not fenced examples, but the
// workflow-launchers guide carries an inline `admin:admin` verification command that also
// gets the caveat (a standalone line, not part of a fenced block), and the workflow-triggering
// guide carries the fenced HTTP API examples that the scoped checker below now covers.
//
// Run from the repository root: node scripts/check-local-credential-boundary.mjs. It
// exits 1 when a file contains a standalone example without the adjacent caveat.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMain } from './lib/is-main.mjs';

const ROOT = process.cwd();
const CAVEAT = 'isolated local AEM SDK only';
const SCOPED = [
  'plugins/aem/cloud-service/skills/aem-workflow-cloud/workflow-development/references/workflow-foundation/quick-start-guide.md',
  'plugins/aem/cloud-service/skills/aem-workflow-cloud/workflow-launchers/references/workflow-foundation/quick-start-guide.md',
  'plugins/aem/cloud-service/skills/aem-workflow-cloud/workflow-model-design/references/workflow-foundation/quick-start-guide.md',
  'plugins/aem/cloud-service/skills/aem-workflow-cloud/workflow-orchestrator/references/workflow-foundation/quick-start-guide.md',
  'plugins/aem/cloud-service/skills/aem-workflow-cloud/workflow-triggering/references/workflow-foundation/quick-start-guide.md',
  'plugins/aem/cloud-service/skills/aem-workflow-cloud/workflow-triggering/references/workflow-triggering/triggering-mechanisms.md',
  'plugins/aem/cloud-service/skills/aem-workflow-cloud/workflow-triggering/guide.md',
];

// Returns findings: { file, line, detail }. Flags fenced blocks that mention
// `admin:admin` and `localhost` while their own section carries no caveat blockquote.
export function checkMarkdown(text, file) {
  const findings = [];
  let fence = null;
  let block = null;
  let caveatSeen = false;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const markdownLine = line.replace(/^(?:\s*> ?)+/, '').trimStart();
    if (!caveatSeen && line.trimStart().startsWith('>') && line.includes(CAVEAT)) caveatSeen = true;
    if (!fence && /^#{1,6} /.test(markdownLine)) caveatSeen = false;
    if (fence) {
      const closing = markdownLine.match(/^(`+|~+)\s*$/);
      if (closing && closing[1][0] === fence.marker && closing[1].length >= fence.length) {
        fence = null;
        if (block && !block.commentOnly && !caveatSeen
            && block.text.includes('admin:admin') && block.text.includes('localhost')) {
          findings.push({
            file,
            line: block.start,
            detail: `example uses admin:admin on localhost without the local-SDK-only caveat: ${block.text.split('\n')[0].trim().slice(0, 80)}`,
          });
        }
        block = null;
      } else if (block) {
        block.text += `\n${line}`;
        if (!markdownLine.startsWith('#')) block.commentOnly = false;
      }
      continue;
    }
    const opening = markdownLine.match(/^(`{3,}|~{3,})/);
    if (opening) {
      fence = { marker: opening[1][0], length: opening[1].length };
      block = { start: i + 1, text: line, commentOnly: true };
    }
  }
  return findings;
}

export function checkLocalCredentialBoundary(root = ROOT) {
  const findings = [];
  for (const rel of SCOPED) {
    const file = join(root, rel);
    if (!existsSync(file)) continue;
    findings.push(...checkMarkdown(readFileSync(file, 'utf8'), rel));
  }
  return findings;
}

if (isMain(import.meta.url)) {
  const findings = checkLocalCredentialBoundary();
  if (findings.length === 0) {
    console.log('check-local-credential-boundary: OK — every admin:admin/localhost example carries the local-SDK-only caveat');
  } else {
    for (const f of findings) console.error(`${f.file}:${f.line}: ${f.detail}`);
    console.error(`check-local-credential-boundary: ${findings.length} finding(s)`);
    process.exit(1);
  }
}
