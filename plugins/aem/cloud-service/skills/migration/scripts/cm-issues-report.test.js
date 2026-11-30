'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const { parseCsv, readCmIssues } = require('./cm-issues-report.js');
const { runPrecheck, renderMarkdown } = require('./cm-quality-precheck.js');

const HEADER = 'Creation Date,File Location,Line Number,Issue,Type,Severity,Effort,Rule,Tags,Documentation,Project File Location';
const DOC = 'https://example.com/docs/rule';
const SERVICE = 'core/src/main/java/com/example/core/ExportService.java';
const IMPORTER = 'core/src/main/java/com/example/core/FeedImporter.java';

function row({ file = SERVICE, line = '12', issue = 'An issue.', type = 'Bug', severity = 'Major', rule = 'java:S0000', project = file, location = `CM-Sonar-Build:${file}` } = {}) {
  return ['2026-01-05', location, line, issue, type, severity, '5min', rule, 'tag', DOC, project]
    .map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',');
}
const csv = (...rows) => `${[HEADER, ...rows].join('\r\n')}\r\n`;

function mkproject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-issues-test-'));
  const write = (rel, content) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), content, 'utf8');
  };
  write('pom.xml', '<project><modelVersion>4.0.0</modelVersion><artifactId>site</artifactId></project>');
  write('core/pom.xml', '<project><modelVersion>4.0.0</modelVersion><artifactId>core</artifactId></project>');
  write(SERVICE, 'package com.example.core;\npublic class ExportService {}\n');
  write(IMPORTER, 'package com.example.core;\nimport java.io.*;\nimport java.util.Properties;\npublic class FeedImporter {\n  Properties read(File f) throws IOException {\n    Properties p = new Properties();\n    InputStream in = new FileInputStream(f);\n    p.load(in);\n    return p;\n  }\n}\n');
  return root;
}

test('parseCsv handles quoted commas, doubled quotes, embedded newlines, CRLF and a BOM', () => {
  const rows = parseCsv('\uFEFFa,b,c\r\n"x, y","say ""hi""","line1\nline2"\r\n');
  assert.deepStrictEqual(rows, [['a', 'b', 'c'], ['x, y', 'say "hi"', 'line1\nline2']]);
});

test('a Major vulnerability fails the Security gate and keeps the rule documentation', () => {
  const root = mkproject();
  const { findings, scan } = readCmIssues(csv(row({ type: 'Vulnerability', severity: 'Major', rule: 'findsecbugs:PATH_TRAVERSAL_IN', issue: 'This API reads a file whose location might be specified by user input.' })), root);
  assert.strictEqual(findings.length, 1);
  const f = findings[0];
  assert.deepStrictEqual(
    { rule: f.rule, severity: f.severity, file: f.file, line: f.line, source: f.source, type: f.type, cmSeverity: f.cmSeverity, docs: f.docs, missing: f.missing },
    { rule: 'findsecbugs:PATH_TRAVERSAL_IN', severity: 'gate', file: SERVICE, line: 12, source: 'cloud-manager', type: 'Vulnerability', cmSeverity: 'Major', docs: DOC, missing: false },
  );
  assert.match(f.fix, /FilenameUtils\.getName/);
  assert.deepStrictEqual(scan.ratings.security, { rating: 'C', fails: true });
  assert.deepStrictEqual(scan.ratings.reliability, { rating: 'A', fails: false });
});

test('severity follows the Cloud Manager rating thresholds for each issue type', () => {
  const root = mkproject();
  const cases = [
    ['Vulnerability', 'Blocker', 'gate'], ['Vulnerability', 'Critical', 'gate'], ['Vulnerability', 'Minor', 'warn'], ['Vulnerability', 'Info', 'info'],
    ['Bug', 'Blocker', 'gate'], ['Bug', 'Critical', 'critical'], ['Bug', 'Major', 'warn'], ['Bug', 'Minor', 'info'],
    ['Code Smell', 'Blocker', 'info'], ['Security Hotspot', 'Major', 'info'],
  ];
  const { findings, scan } = readCmIssues(csv(...cases.map(([type, severity]) => row({ type, severity }))), root);
  assert.deepStrictEqual(findings.map((f) => f.severity), cases.map((c) => c[2]));
  assert.deepStrictEqual(scan.ratings.reliability, { rating: 'E', fails: true });
  assert.deepStrictEqual(scan.counts, { Vulnerability: 4, Bug: 4, 'Code Smell': 1, other: 1 });
});

test('a Critical bug alone keeps reliability at D, which passes', () => {
  const { scan } = readCmIssues(csv(row({ type: 'Bug', severity: 'Critical' })), mkproject());
  assert.deepStrictEqual(scan.ratings.reliability, { rating: 'D', fails: false });
});

test('the path falls back to the component key and flags files missing from the workspace', () => {
  const root = mkproject();
  const { findings, scan } = readCmIssues(csv(
    row({ project: '', location: `CM-Sonar-Build:${SERVICE}` }),
    row({ project: 'core/src/main/java/com/example/core/Gone.java' }),
  ), root);
  assert.deepStrictEqual(findings.map((f) => [f.file, f.missing]), [[SERVICE, false], ['core/src/main/java/com/example/core/Gone.java', true]]);
  assert.strictEqual(scan.missingFiles, 1);
});

test('a file that is not a Cloud Manager issues export is rejected with the missing columns', () => {
  assert.throws(() => readCmIssues('Name,Value\r\na,b\r\n', mkproject()), /not a Cloud Manager issues export.*Issue.*Type.*Severity.*Rule/);
});

test('runPrecheck --cm-issues fails on Cloud Manager findings, replaces the matching local heuristic and reports Security as evaluated', () => {
  const root = mkproject();
  const csvFile = path.join(root, 'build_project_issues.csv');
  fs.writeFileSync(csvFile, csv(
    row({ type: 'Vulnerability', severity: 'Major', rule: 'findsecbugs:PATH_TRAVERSAL_IN' }),
    row({ file: IMPORTER, line: '7', type: 'Bug', severity: 'Blocker', rule: 'java:S2095', issue: 'Use try-with-resources or close this "FileInputStream".' }),
    row({ type: 'Code Smell', severity: 'Minor', rule: 'java:S1118' }),
  ));
  assert.deepStrictEqual(runPrecheck(root).findings.filter((f) => f.rule === 'java:S2095').map((f) => f.file), [IMPORTER]);
  const r = runPrecheck(root, { cmIssues: csvFile });
  assert.strictEqual(r.status, 'fail');
  assert.deepStrictEqual(r.findings.filter((f) => f.rule === 'java:S2095').map((f) => f.source), ['cloud-manager']);
  assert.strictEqual(r.cmScan.file, 'build_project_issues.csv');
  assert.ok(!r.notChecked.some((n) => /Security rating/.test(n)));
  const md = renderMarkdown(r);
  assert.match(md, /## Cloud Manager scan report/);
  assert.match(md, /\| Security \| C \| below B \| \*\*fail\*\* \|/);
  assert.match(md, /\| Reliability \| E \| below D \| \*\*fail\*\* \|/);
  assert.match(md, /\*\*findsecbugs:PATH_TRAVERSAL_IN\*\* — Vulnerability, Major × 1/);
  assert.match(md, new RegExp(`Rule documentation: ${DOC}`));
  assert.match(md, /\| `java:S1118` \| Code Smell \| Minor \| 1 \|/);
});

test('the CLI rejects --cm-issues with --baseline, and a missing CSV, as usage errors', () => {
  const root = mkproject();
  const cli = path.join(__dirname, 'cm-quality-precheck.js');
  const both = spawnSync(process.execPath, [cli, root, '--cm-issues', 'x.csv', '--baseline', 'y.json'], { encoding: 'utf8' });
  assert.strictEqual(both.status, 2);
  assert.match(both.stderr, /--cm-issues cannot be combined with --baseline/);
  const missing = spawnSync(process.execPath, [cli, root, '--cm-issues', path.join(root, 'nope.csv')], { encoding: 'utf8' });
  assert.strictEqual(missing.status, 2);
  assert.match(missing.stderr, /No such file/);
});
