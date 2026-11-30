'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const { parseCsv, readCmIssues, renderCmScanSection, toCmCsv } = require('./cm-issues-report.js');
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

test('package and dependency rows keep their Maven coordinates and are never counted as missing files', () => {
  const root = mkproject();
  const { findings, scan } = readCmIssues(csv(
    row({ location: 'com.example:site.ui.apps:1.0-SNAPSHOT', project: '', line: '0', rule: 'IndexReindexProperty', issue: "Index definition detected at /oak:index/x. 'reindex' property is not allowed" }),
    row({ location: '', project: 'com.adobe.acs:acs-aem-commons-bundle:6.17.6', line: '0', type: 'Vulnerability', severity: 'Info', rule: 'java:S1874' }),
  ), root);
  assert.deepStrictEqual(findings.map((f) => [f.file, f.component, f.line, f.missing]), [
    [null, 'com.example:site.ui.apps:1.0-SNAPSHOT', 0, false],
    [null, 'com.adobe.acs:acs-aem-commons-bundle:6.17.6', 0, false],
  ]);
  assert.strictEqual(scan.missingFiles, 0);
  const md = renderCmScanSection({ ...scan, file: 'x.csv' }, findings.map((f) => ({ ...f, severity: 'warn' }))).join('\n');
  assert.match(md, /\n {2}- package `com\.example:site\.ui\.apps:1\.0-SNAPSHOT`\n/);
});

test('a Cloud Manager S2095 on an executor gets the component-lifecycle fix, not the stream fix', () => {
  const { findings } = readCmIssues(csv(
    row({ type: 'Bug', severity: 'Blocker', rule: 'java:S2095', issue: 'Use try-with-resources or close this "ScheduledExecutorService" in a "finally" clause.' }),
    row({ type: 'Bug', severity: 'Blocker', rule: 'java:S2095', issue: 'Use try-with-resources or close this "FileInputStream" in a "finally" clause.' }),
  ), mkproject());
  assert.match(findings[0].fix, /@Activate[\s\S]*@Deactivate/);
  assert.match(findings[1].fix, /^Open the resource in a try-with-resources header/);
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

test('toCmCsv writes locally checked Cloud Manager rules in the issues-export format, and nothing else', () => {
  const EXEC = 'core/src/main/java/com/example/core/StatusService.java';
  const PKG = 'com.example:site.ui.apps:1.0-SNAPSHOT';
  const { text, count } = toCmCsv([
    { rule: 'BannedPath', severity: 'critical', file: 'ui.apps/src/main/content/META-INF/vault/filter.xml', line: 4, message: 'Package filter installs content under /libs/foo (Critical: customer packages must not modify /libs).' },
    { rule: 'AEM Rules:AEM-3', severity: 'critical', file: SERVICE, line: 38, fieldType: 'org.apache.sling.api.resource.ResourceResolver', message: 'm' },
    { rule: 'java:S2095', severity: 'gate', file: EXEC, line: 109, resourceType: 'ScheduledExecutorService', message: 'm' },
    { rule: 'IndexType', severity: 'gate', file: 'ui.apps/src/main/content/jcr_root/_oak_index/a/.content.xml', line: 3, message: "a: index type is 'property'; custom index definitions must be type lucene (Blocker)." },
    { rule: 'java:S2168', severity: 'gate', file: SERVICE, line: 20, message: 'm' },
    { rule: 'java:S2276', severity: 'gate', file: SERVICE, line: 9, message: 'm' },
    { rule: 'module-without-tests', severity: 'info', file: 'core', line: null, message: 'm' },
    { rule: 'jacoco-too-old', severity: 'gate', file: 'pom.xml', line: 5, message: 'm' },
    { rule: 'java:S2095', severity: 'gate', file: SERVICE, line: 1, source: 'cloud-manager', message: 'm' },
  ], { createdAt: '2026-01-05T10:00:00.000Z', packageOf: (file) => (file.startsWith('ui.apps/') ? PKG : null) });
  const D = '2026-01-05T10:00:00.000000000Z';
  const doc = (id) => `https://www.adobe.com/go/aem_cmcq_${id}_en`;
  assert.strictEqual(count, 6);
  assert.strictEqual(text, [
    HEADER,
    `${D},CM-Sonar-Build:${SERVICE},9,"Replace the call to ""Thread.sleep(...)"" with a call to ""wait(...)"".",Bug,Blocker,5min,java:S2276,"multi-threading,performance,cert",${doc('s2276')},${SERVICE}`,
    `${D},CM-Sonar-Build:${SERVICE},20,Remove this dangerous instance of double-checked locking.,Bug,Blocker,20min,java:S2168,"cert,cwe,design,multi-threading,singleton",${doc('s2168')},${SERVICE}`,
    `${D},CM-Sonar-Build:${EXEC},109,"Use try-with-resources or close this ""ScheduledExecutorService"" in a ""finally"" clause.",Bug,Blocker,5min,java:S2095,"cert,cwe,denial-of-service,leak",${doc('s2095')},${EXEC}`,
    `${D},${PKG},0,a: index type is 'property'; custom index definitions must be type lucene.,Bug,Blocker,,IndexType,,${doc('indextype')},`,
    `${D},CM-Sonar-Build:${SERVICE},38,Usage of org.apache.sling.api.resource.ResourceResolver as a field is not thread safe.,Bug,Critical,1h,AEM Rules:AEM-3,aem,${doc('aem-3')},${SERVICE}`,
    `${D},${PKG},0,Package filter installs content under /libs/foo (Critical: customer packages must not modify /libs).,Bug,Critical,,BannedPath,,${doc('bannedpath')},`,
    '',
  ].join('\r\n'));

  // The reader of real Cloud Manager exports accepts it unchanged.
  const back = readCmIssues(text, mkproject()).findings;
  assert.deepStrictEqual(back.map((f) => [f.rule, f.severity, f.file || f.component]), [
    ['java:S2276', 'gate', SERVICE], ['java:S2168', 'gate', SERVICE], ['java:S2095', 'gate', EXEC],
    ['IndexType', 'gate', PKG], ['AEM Rules:AEM-3', 'critical', SERVICE], ['BannedPath', 'critical', PKG],
  ]);
});

test('the CLI writes --csv from a project scan, with content-package coordinates from the module pom', () => {
  const root = mkproject();
  const put = (rel, content) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), content, 'utf8');
  };
  put('ui.apps/pom.xml', '<project><parent><groupId>com.example</groupId><artifactId>site</artifactId><version>${revision}</version></parent><properties><revision>1.0-SNAPSHOT</revision></properties><artifactId>site.ui.apps</artifactId><dependencies><dependency><groupId>org.other</groupId><artifactId>dep</artifactId><version>2</version></dependency></dependencies></project>');
  put('ui.apps/src/main/content/jcr_root/_oak_index/custom/.content.xml', '<jcr:root xmlns:jcr="x" jcr:primaryType="oak:QueryIndexDefinition" type="property"/>');
  const cli = path.join(__dirname, 'cm-quality-precheck.js');
  const out = path.join(root, 'cm-issues.csv');
  const run = spawnSync(process.execPath, [cli, root, '--csv', out], { encoding: 'utf8' });
  assert.strictEqual(run.status, 1);
  const rows = parseCsv(fs.readFileSync(out, 'utf8'));
  assert.deepStrictEqual(rows[0], HEADER.split(','));
  assert.deepStrictEqual(rows.slice(1).map((c) => [c[1], c[2], c[3], c[7], c[10]]), [
    [`CM-Sonar-Build:${IMPORTER}`, '7', 'Use try-with-resources or close this "FileInputStream" in a "finally" clause.', 'java:S2095', IMPORTER],
    ['com.example:site.ui.apps:1.0-SNAPSHOT', '0', "custom: index type is 'property'; custom index definitions must be type lucene.", 'IndexType', ''],
  ]);
  assert.match(run.stdout, /`cm-issues\.csv` \(2 issues\)/);
  assert.match(run.stdout, /does not mean Cloud Manager passes/);

  const both = spawnSync(process.execPath, [cli, root, '--csv', out, '--cm-issues', 'x.csv'], { encoding: 'utf8' });
  assert.strictEqual(both.status, 2);
  assert.match(both.stderr, /--csv cannot be combined with --cm-issues/);
});
