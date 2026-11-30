/**
 * Cloud Manager issues export → precheck findings (Branch J, `--cm-issues`)
 *
 * Reads the CSV that Cloud Manager offers for download from a pipeline's Code
 * Quality step (`build_project_issues.csv`): one row per issue, with its Type
 * (Vulnerability, Bug, Code Smell), Severity, Rule, a link to the rule's
 * documentation, and the repository-relative file.
 *
 * From that list it recomputes the two Critical ratings with Cloud Manager's
 * thresholds (SonarQube letters: A none, B ≥1 Minor, C ≥1 Major, D ≥1 Critical,
 * E ≥1 Blocker):
 *
 *   - **Security**, over vulnerabilities: fails below B, so a single Major,
 *     Critical or Blocker vulnerability fails the pipeline.
 *   - **Reliability**, over bugs: fails below D, so only a Blocker bug fails it.
 *
 * The Maintainability rating depends on the technical-debt ratio, which the
 * export does not contain, so code smells are listed but not rated.
 *
 * The export is a snapshot of one pipeline run: a fix is confirmed only by the
 * next run. `cm-quality-precheck.js --cm-issues <csv>` uses this module.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const { collapsible } = require('./md-collapse.js');

const RATING_BY_SEVERITY = { Blocker: 'E', Critical: 'D', Major: 'C', Minor: 'B' };
const TYPES = { vulnerability: 'Vulnerability', bug: 'Bug', 'code smell': 'Code Smell' };
const REQUIRED = ['Issue', 'Type', 'Severity', 'Rule'];
const PATH_COLUMNS = ['Project File Location', 'File Location'];
const LOCATION_LIMIT = 10;

const SAFE_PATH = 'Build the path from a fixed base directory plus only the last segment of the external name (`FilenameUtils.getName(name)`), or use `Files.createTempFile(...)` for scratch files. If the name can never come from outside the code, the finding is a false positive: suppress it on the member with a reason.';
const FIXES = {
  PATH_TRAVERSAL_IN: SAFE_PATH,
  PATH_TRAVERSAL_OUT: SAFE_PATH,
  S2095: 'Open the resource in a try-with-resources header. Never close a stream the method did not open.',
  S2168: 'Declare the field volatile, or use a holder class.',
  S2276: 'Sleep outside the synchronized region, or use lock.wait(timeout).',
};
const GENERIC_FIX = 'Fix each site as the rule documentation describes.';

const ruleId = (rule) => String(rule).split(':').pop();
const sentence = (s) => (/[.!?]$/.test(s) ? s : `${s}.`);
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** RFC 4180 CSV: quoted fields, doubled quotes, embedded line breaks, CRLF or LF, optional BOM. */
function parseCsv(text) {
  const s = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (s[i + 1] === '"') { field += '"'; i++; } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function formatError(message) {
  return Object.assign(new Error(message), { code: 'CM_ISSUES_FORMAT' });
}

function columnIndex(header) {
  const index = new Map(header.map((h, i) => [h.trim().toLowerCase(), i]));
  const missing = REQUIRED.filter((c) => !index.has(c.toLowerCase()));
  if (!PATH_COLUMNS.some((c) => index.has(c.toLowerCase()))) missing.push(PATH_COLUMNS.join(' or '));
  if (missing.length) throw formatError(`The file is not a Cloud Manager issues export: missing column(s) ${missing.join(', ')}.`);
  return (row, name) => {
    const i = index.get(name.toLowerCase());
    return i === undefined ? '' : String(row[i] || '').trim();
  };
}

/** Repository-relative path: `Project File Location`, else the component key (`<project>:<path>`) without its prefix. */
function issuePath(projectFile, location) {
  let p = projectFile;
  if (!p && location) p = location.slice(location.lastIndexOf(':') + 1);
  return p.replace(/\\/g, '/').replace(/^\.?\/+/, '');
}

const titleCase = (s) => (s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : s);

function severityFor(type, cmSeverity) {
  if (type === 'Vulnerability') {
    if (['Blocker', 'Critical', 'Major'].includes(cmSeverity)) return 'gate';
    return cmSeverity === 'Minor' ? 'warn' : 'info';
  }
  if (type === 'Bug') return { Blocker: 'gate', Critical: 'critical', Major: 'warn' }[cmSeverity] || 'info';
  return 'info';
}

function rating(findings, type) {
  const letters = findings.filter((f) => f.type === type).map((f) => RATING_BY_SEVERITY[f.cmSeverity] || 'A');
  return letters.reduce((worst, l) => (l > worst ? l : worst), 'A');
}

/**
 * @param {string} text  The CSV export.
 * @param {string} root  Project root, to check that each reported file is in this workspace.
 * @returns {{ findings: object[], scan: { total, counts, ratings, missingFiles } }}
 */
function readCmIssues(text, root) {
  const [header = [], ...rows] = parseCsv(text);
  const col = columnIndex(header);
  const findings = [];
  for (const row of rows) {
    if (row.every((v) => !v.trim())) continue;
    const rawType = col(row, 'Type').toLowerCase().replace(/_/g, ' ');
    const type = TYPES[rawType] || titleCase(col(row, 'Type'));
    const cmSeverity = titleCase(col(row, 'Severity'));
    const rule = col(row, 'Rule');
    const file = issuePath(col(row, 'Project File Location'), col(row, 'File Location')) || null;
    const line = Number.parseInt(col(row, 'Line Number'), 10);
    const docs = col(row, 'Documentation');
    findings.push({
      rule,
      severity: severityFor(type, cmSeverity),
      file,
      line: Number.isFinite(line) ? line : null,
      message: col(row, 'Issue').replace(/\s+/g, ' '),
      fix: FIXES[ruleId(rule)] || GENERIC_FIX,
      source: 'cloud-manager',
      type,
      cmSeverity,
      docs: /^https?:\/\//.test(docs) ? docs : null,
      missing: Boolean(file) && !fs.existsSync(path.join(root, file)),
    });
  }
  const security = rating(findings, 'Vulnerability');
  const reliability = rating(findings, 'Bug');
  const counts = { Vulnerability: 0, Bug: 0, 'Code Smell': 0, other: 0 };
  for (const f of findings) counts[f.type in counts ? f.type : 'other'] += 1;
  return {
    findings,
    scan: {
      total: findings.length,
      counts,
      ratings: { security: { rating: security, fails: security > 'B' }, reliability: { rating: reliability, fails: reliability === 'E' } },
      missingFiles: findings.filter((f) => f.missing).length,
    },
  };
}

/** Add Cloud Manager's findings; each replaces one local heuristic finding of the same rule and file. */
function mergeCmFindings(findings, cmFindings) {
  const key = (f) => `${ruleId(f.rule)}|${f.file}`;
  const remaining = new Map();
  for (const f of cmFindings) remaining.set(key(f), (remaining.get(key(f)) || 0) + 1);
  for (let i = 0; i < findings.length;) {
    const n = remaining.get(key(findings[i])) || 0;
    if (n > 0) { remaining.set(key(findings[i]), n - 1); findings.splice(i, 1); } else i++;
  }
  findings.push(...cmFindings);
  return findings;
}

function groupByRule(findings) {
  const groups = new Map();
  for (const f of findings) {
    const k = `${f.rule}|${f.type}|${f.cmSeverity}`;
    if (!groups.has(k)) groups.set(k, { rule: f.rule, type: f.type, cmSeverity: f.cmSeverity, message: f.message, fix: f.fix, docs: f.docs, items: [] });
    groups.get(k).items.push(f);
  }
  return [...groups.values()].sort((a, b) => b.items.length - a.items.length || a.rule.localeCompare(b.rule));
}

const SECTIONS = [['gate', 'Fails the gate — fix first'], ['critical', 'Critical — one step from failing'], ['warn', 'Lowers a rating without failing it']];

/** The report's "Cloud Manager scan report" section, from `scan` (with `file`) and the Cloud Manager findings. */
function renderCmScanSection(scan, findings) {
  const c = scan.counts;
  const verdict = (r) => (r.fails ? '**fail**' : 'pass');
  const out = ['## Cloud Manager scan report', ''];
  out.push(`From \`${scan.file}\`: ${count(scan.total, 'issue')} — ${count(c.Vulnerability, 'vulnerability', 'vulnerabilities')}, ${count(c.Bug, 'bug')}, ${count(c['Code Smell'], 'code smell')}${c.other ? `, ${c.other} other` : ''}. The ratings are recomputed from this list with Cloud Manager's thresholds. The list is a snapshot of one pipeline run: only the next run confirms a fix.`, '');
  out.push('| Metric | Rating | Fails | Result |', '|---|---|---|---|',
    `| Security | ${scan.ratings.security.rating} | below B | ${verdict(scan.ratings.security)} |`,
    `| Reliability | ${scan.ratings.reliability.rating} | below D | ${verdict(scan.ratings.reliability)} |`,
    '| Maintainability | — | below A | not computable: it depends on the technical-debt ratio, which the export does not contain |', '');
  if (scan.missingFiles) {
    out.push(`> ⚠️ ${count(scan.missingFiles, 'issue')} point${scan.missingFiles === 1 ? 's' : ''} to files that are not in this workspace: the scan is from another commit or branch, or the paths differ. Check out the scanned commit before you fix those.`, '');
  }
  const loc = (f) => (f.file ? `\`${f.file}${f.line ? `:${f.line}` : ''}\`` : 'project level');
  for (const [sev, title] of SECTIONS) {
    const groups = groupByRule(findings.filter((f) => f.severity === sev));
    if (!groups.length) continue;
    out.push(`### ${title}`, '');
    for (const g of groups) {
      out.push(`- **${g.rule}** — ${g.type}, ${g.cmSeverity} × ${g.items.length}. ${sentence(g.message)} Fix: ${g.fix}${g.docs ? ` Rule documentation: ${g.docs}` : ''}`);
      for (const f of g.items.slice(0, LOCATION_LIMIT)) {
        out.push(`  - ${loc(f)}${f.missing ? ' *(not in this workspace)*' : ''}${f.message !== g.message ? ` — ${f.message}` : ''}`);
      }
      if (g.items.length > LOCATION_LIMIT) out.push(`  - … ${g.items.length - LOCATION_LIMIT} more (\`--json\` lists every site)`);
    }
    out.push('');
  }
  const other = groupByRule(findings.filter((f) => f.severity === 'info'));
  if (other.length) {
    out.push('### Other issues (do not change the gate result)', '');
    out.push(...collapsible(['| Rule | Type | Severity | Issues |', '|---|---|---|---|'],
      other.map((g) => `| \`${g.rule}\` | ${g.type} | ${g.cmSeverity} | ${g.items.length} |`), { noun: 'more rules' }), '');
  }
  return out;
}

module.exports = { parseCsv, readCmIssues, mergeCmFindings, renderCmScanSection };
