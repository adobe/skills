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
 *
 * `toCmCsv` goes the other way for `cm-quality-precheck.js --csv <file>`: it
 * writes the local findings in the same columns, quoting and CRLF rows, limited
 * to the rules Cloud Manager reports.
 *
 * `CM_RULES` is the one table of the rules the precheck checks locally, with
 * Cloud Manager's type and severity for each: the precheck derives its own
 * severities and its predicted ratings from it, `toCmCsv` its rows, and
 * `compareWithCm` the detection gaps between a local scan and a real export.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const { collapsible } = require('./md-collapse.js');

const RATING_BY_SEVERITY = { Blocker: 'E', Critical: 'D', Major: 'C', Minor: 'B' };
const TYPES = { vulnerability: 'Vulnerability', bug: 'Bug', 'code smell': 'Code Smell', 'security hotspot': 'Security Hotspot' };
const REQUIRED = ['Issue', 'Type', 'Severity', 'Rule'];
const PATH_COLUMNS = ['Project File Location', 'File Location'];
const LOCATION_LIMIT = 10;
const SEVERITY_RANK = { gate: 0, critical: 1, warn: 2, info: 3 };

const SAFE_PATH = 'Build the path from a fixed base directory plus only the last segment of the external name (`FilenameUtils.getName(name)`), and use constant prefixes and suffixes for temporary files. In test code, read fixtures as class-path resources (`getClass().getResourceAsStream(...)`) or from a JUnit `@TempDir`. If the value can never come from outside the code, the finding is a false positive: suppress it on the member with a reason.';
const AEM3_FIX = 'Do not keep it in a field of a shared component, servlet or filter. Get the resolver per request (request.getResourceResolver()) or per operation (resolverFactory.getServiceResourceResolver(...) in try-with-resources), and adapt sessions and managers from that local resolver.';
const TIMEOUT_FIX = 'Give every client connect and socket (read) timeouts of 60 seconds or less: `builder.setDefaultRequestConfig(RequestConfig.custom().setConnectTimeout(...).setSocketTimeout(...).build())` for Apache HttpClient, `setConnectTimeout`/`setReadTimeout` on a `URLConnection`. Recipe: {code-assessment}/outbound-call-timeouts/guide.md.';
const FIXES = {
  PATH_TRAVERSAL_IN: SAFE_PATH,
  PATH_TRAVERSAL_OUT: SAFE_PATH,
  S2095: 'Open the resource in a try-with-resources header. Never close a stream the method did not open.',
  S2168: 'Declare the field volatile, or use a holder class.',
  S2276: 'Sleep outside the synchronized region, or use lock.wait(timeout).',
  'AEM-3': AEM3_FIX,
  ConnectionTimeoutMechanism: TIMEOUT_FIX,
  S4790: 'A hotspot does not change the Security rating. If the hash protects anything (password, token, signature), use SHA-256 or stronger; for a checksum or a cache key, a reviewer marks the hotspot safe in Cloud Manager.',
  CloudServiceIncompatibleWorkflowProcess: 'Migrate the workflow model with Branch H (Adobe\'s wf-migrator): it removes the step or maps it to an Asset Compute processing profile. Never delete the steps by hand.',
  ConfigAndInstallShouldOnlyContainOsgiNodes: 'Rename the node so that the path has no `config` or `install` segment. For in-place RTE settings, move `cq:inplaceEditing/config` to e.g. `inplaceEditingConfig` and set `configPath="inplaceEditingConfig"` on `cq:inplaceEditing`.',
  SupportedRunmode: 'Rename the folder to a Cloud Service run mode: `config[.author|.publish][.dev|.stage|.prod|.rde]` (service first) or `install[.author|.publish]`. Ask the user which run mode it maps to; never pick one.',
  StaticTemplateUsage: 'Convert the static template to an editable template with Branch C (template modernization).',
  LegacyFoundationComponentUsage: 'Rebase the component on the matching Core Component. This skill does not automate it.',
  ComponentWithOnlyClassicUIDialog: 'Convert the Classic UI dialog to a Coral 3 `cq:dialog` with Branch D (`lui`).',
  'CQBP-75': 'Register the servlet by resource type (`sling.servlet.resourceTypes` with selectors and extensions) instead of `sling.servlet.paths`. The URL changes: agree it with the user, and update the Dispatcher filters and callers.',
  'CQBP-71': 'Use the resource type relative to the search path (`myapp/components/text`) instead of an absolute `/apps/...` or `/libs/...` path.',
  // Rules only Cloud Manager's report names (data flow, serialization); the agent fixes them at the reported line.
  S2259: 'Guard the value the message names before it is dereferenced: an early return or a null check where it can be null (`adaptTo`, `getResource`, `getChild`, `getValueMap().get` and similar return null). Do not wrap the line in a catch of NullPointerException.',
  S3655: 'Use `orElse`, `orElseThrow`, `ifPresent` or `map` instead of `get()` on an Optional that may be empty.',
  S2583: 'The condition is always true or always false at that point: remove the dead branch, or fix the logic that makes it constant. Check what the author meant before deleting code.',
  IS2_INCONSISTENT_SYNC: 'The field is read or written both inside and outside a lock. Make every access synchronized on the same lock, or make the field `volatile`/an atomic type when it is set once (for example in @Activate/@Modified).',
  S1948: 'The class is Serializable (a servlet), so each field must be serializable or `transient`. Mark @Reference service fields and other non-serializable fields `transient`.',
  'AEM-7': 'Close what the method opened in a finally block, or better in try-with-resources: `try (ResourceResolver resolver = resolverFactory.getServiceResourceResolver(...))`, and adapt the Session from that resolver. Never log out a Session the method did not open.',
};
const GENERIC_FIX = 'Fix each site as the rule documentation describes.';
const EXECUTOR_FIX = 'In an OSGi component, keep the pool in a field: create it in @Activate and shut it down in @Deactivate, or use the Sling Scheduler or Sling Jobs instead of a private pool. For a pool used only inside this method, open it in a try-with-resources header. Calling shutdown() alone does not satisfy the rule.';
const THIRD_PARTY_FIX = 'The issue is in a package or library the project embeds, not in its own code. Upgrade the dependency to a release without it, or replace or drop it; never patch the vendor package.';

const ruleId = (rule) => String(rule).split(':').pop();
const fixFor = (rule, message) => {
  if (ruleId(rule) === 'S2095' && /Executor/.test(message)) return EXECUTOR_FIX;
  if (FIXES[ruleId(rule)]) return FIXES[ruleId(rule)];
  return /^(Index|OakIndex|CanUseSimplifiedIndexManagement)/.test(ruleId(rule)) ? 'Fix the index definition with Branch F (oakIndex).' : GENERIC_FIX;
};
const sentence = (s) => (/[.!?]$/.test(s) ? s : `${s}.`);
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const CSV_HEADER = ['Creation Date', 'File Location', 'Line Number', 'Issue', 'Type', 'Severity', 'Effort', 'Rule', 'Tags', 'Documentation', 'Project File Location'];
const CM_SEVERITIES = ['Blocker', 'Critical', 'Major', 'Minor', 'Info'];
const oakpal = (severity) => ({ type: 'Bug', severity, effort: '', tags: '', inPackage: true });
const pathTraversal = { type: 'Vulnerability', severity: 'Major', effort: '', tags: 'cwe,owasp-a4,wasc' };
// Rules this precheck checks locally, as Cloud Manager reports them. Type, Severity, Effort, Tags and the Issue
// text are Cloud Manager's own where an export showed them; the other rows keep the precheck's description.
// PATH_TRAVERSAL_OUT has not appeared in an export yet: its metadata mirrors PATH_TRAVERSAL_IN.
const CM_RULES = {
  'java:S2095': { type: 'Bug', severity: 'Blocker', effort: '5min', tags: 'cert,cwe,denial-of-service,leak', issue: (f) => `Use try-with-resources or close this "${f.resourceType}" in a "finally" clause.` },
  'java:S2168': { type: 'Bug', severity: 'Blocker', effort: '20min', tags: 'cert,cwe,design,multi-threading,singleton', issue: () => 'Remove this dangerous instance of double-checked locking.' },
  'java:S2276': { type: 'Bug', severity: 'Blocker', effort: '5min', tags: 'multi-threading,performance,cert', issue: () => 'Replace the call to "Thread.sleep(...)" with a call to "wait(...)".' },
  'AEM Rules:AEM-3': { type: 'Bug', severity: 'Critical', effort: '1h', tags: 'aem', issue: (f) => `Usage of ${f.fieldType} as a field is not thread safe.` },
  'CQRules:ConnectionTimeoutMechanism': { type: 'Bug', severity: 'Critical', effort: '15min', tags: '' },
  'findsecbugs:PATH_TRAVERSAL_IN': pathTraversal,
  'findsecbugs:PATH_TRAVERSAL_OUT': pathTraversal,
  IndexType: oakpal('Blocker'),
  IndexAsyncProperty: oakpal('Blocker'),
  IndexTikaNode: oakpal('Blocker'),
  IndexDamAssetLucene: oakpal('Blocker'),
  BannedPath: oakpal('Critical'),
  CloudServiceIncompatibleWorkflowProcess: { type: 'Bug', severity: 'Blocker', effort: '', tags: 'aem,cloud-service-compatibility', inPackage: true },
  ConfigAndInstallShouldOnlyContainOsgiNodes: { type: 'Bug', severity: 'Major', effort: '', tags: 'aem', inPackage: true },
};
const LOCAL_RULE_IDS = new Set(Object.keys(CM_RULES).map(ruleId));

// Where a rule's fix lives. `fix`: a recipe the agent applies after confirming the site; `branch`: the migration
// branch that owns the change; `manual`: needs the user's decision, or the rule is not checked locally.
const GATE_GUIDE = 'references/cloud-manager-quality-gate.md';
const ROUTES = {
  S2095: { route: 'fix', ref: `${GATE_GUIDE}#3-fix-in-this-order` },
  S2168: { route: 'fix', ref: `${GATE_GUIDE}#3-fix-in-this-order` },
  S2276: { route: 'fix', ref: `${GATE_GUIDE}#3-fix-in-this-order` },
  'AEM-3': { route: 'fix', ref: `${GATE_GUIDE}#3-fix-in-this-order` },
  PATH_TRAVERSAL_IN: { route: 'fix', ref: `${GATE_GUIDE}#fix-from-cloud-managers-report` },
  PATH_TRAVERSAL_OUT: { route: 'fix', ref: `${GATE_GUIDE}#fix-from-cloud-managers-report` },
  ConnectionTimeoutMechanism: { route: 'fix', ref: '{code-assessment}/outbound-call-timeouts/guide.md' },
  'CQBP-71': { route: 'fix', ref: `${GATE_GUIDE}#fix-from-cloud-managers-report` },
  ...Object.fromEntries(['S2259', 'S3655', 'S2583', 'IS2_INCONSISTENT_SYNC', 'S1948', 'AEM-7'].map((id) => [id, { route: 'fix', ref: `${GATE_GUIDE}#fix-from-cloud-managers-report` }])),
  CloudServiceIncompatibleWorkflowProcess: { route: 'branch', branch: 'H', ref: 'references/asset-workflow/flow.md' },
  StaticTemplateUsage: { route: 'branch', branch: 'C', ref: 'references/template-modernization/template-modernization-context.md' },
  ComponentWithOnlyClassicUIDialog: { route: 'branch', branch: 'D', ref: 'references/legacy-ui/dialog/context.md' },
  ClassicUIAuthoringMode: { route: 'branch', branch: 'D', ref: 'references/legacy-ui/dialog/context.md' },
  'AMSCORE-554': { route: 'branch', branch: 'B', ref: '{code-assessment}/scheduler/SKILL.md' },
};
const OAK_ROUTE = { route: 'branch', branch: 'F', ref: 'references/oak-index.md' };

/** How a finding is remediated: its route (`fix`, `branch`, `manual`, `third-party`), and the reference to follow. */
function remediationFor(f) {
  if (f.thirdParty) return { route: 'third-party', ref: null };
  const id = ruleId(f.rule);
  if (ROUTES[id]) return ROUTES[id];
  if (/^(Index|OakIndex|CanUseSimplifiedIndexManagement)/.test(id)) return OAK_ROUTE;
  return { route: 'manual', ref: f.docs || null };
}

function routeLabel(r) {
  if (r.route === 'third-party') return 'third-party dependency, manual';
  if (r.route === 'branch') return `Branch ${r.branch} (\`${r.ref}\`)`;
  if (r.route === 'fix') return `fix recipe (\`${r.ref}\`)`;
  return 'manual';
}
const csvField = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const docLink = (rule) => `https://www.adobe.com/go/aem_cmcq_${ruleId(rule).toLowerCase().slice(0, 20)}_en`;
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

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

/** Content-package and dependency rows name Maven coordinates (`group:artifact:version`) instead of a file. */
const COORDINATES = /^[^:\s]+:[^:/\s]+:[^:/\s]+$/;
function issueTarget(projectFile, location) {
  const component = [projectFile, location].find((v) => COORDINATES.test(v));
  if (component) return { file: null, component };
  return { file: issuePath(projectFile, location) || null, component: null };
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

/** Security (fails below B) and Reliability (fails below D) ratings over findings that carry `type` and `cmSeverity`. */
function ratingsOf(findings) {
  const security = rating(findings, 'Vulnerability');
  const reliability = rating(findings, 'Bug');
  return { security: { rating: security, fails: security > 'B' }, reliability: { rating: reliability, fails: reliability === 'E' } };
}

/** Cloud Manager's type and severity for a locally checked rule, with the precheck severity they imply. */
function cmMeta(rule) {
  const cm = CM_RULES[rule];
  return cm ? { type: cm.type, cmSeverity: cm.severity, severity: severityFor(cm.type, cm.severity) } : null;
}

/** The repository path a package-level issue names (`/apps/...`, `/conf/...`, `/oak:index/...`). */
function repositoryPathIn(message) {
  const m = /(?:^|[\s'"])(\/(?:apps|libs|conf|etc|var|content|home|oak:index)(?:\/[^\s'"[\],]*)?)/.exec(message);
  return m ? m[1].replace(/[.:;]+$/, '') : null;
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
    const { file, component } = issueTarget(col(row, 'Project File Location'), col(row, 'File Location'));
    const line = Number.parseInt(col(row, 'Line Number'), 10);
    const docs = col(row, 'Documentation');
    const message = col(row, 'Issue').replace(/\s+/g, ' ');
    const jcrPath = component ? repositoryPathIn(message) : null;
    findings.push({
      rule,
      severity: severityFor(type, cmSeverity),
      file,
      ...(component ? { component } : {}),
      ...(jcrPath ? { jcrPath } : {}),
      line: Number.isFinite(line) ? line : null,
      message,
      fix: fixFor(rule, message),
      source: 'cloud-manager',
      type,
      cmSeverity,
      docs: /^https?:\/\//.test(docs) ? docs : null,
      missing: Boolean(file) && !fs.existsSync(path.join(root, file)),
    });
  }
  const counts = { Vulnerability: 0, Bug: 0, 'Code Smell': 0, other: 0 };
  for (const f of findings) counts[f.type in counts ? f.type : 'other'] += 1;
  return {
    findings,
    scan: {
      total: findings.length,
      counts,
      ratings: ratingsOf(findings),
      missingFiles: findings.filter((f) => f.missing).length,
    },
  };
}

const COORDS = /^([^:\s]+):([^:/\s]+):([^:/\s]+)$/;

/**
 * Mark Cloud Manager findings in packages or libraries the project does not build (for example an embedded
 * ACS AEM Commons package) as `thirdParty`: neither the group nor the artifact of their coordinates is one of
 * the project's (`own.groups`, `own.artifacts`, from its poms and package plugin settings). Without any, nothing is marked.
 */
function markThirdParty(cmFindings, own) {
  if (!own || !own.artifacts || !own.artifacts.size) return cmFindings;
  for (const f of cmFindings) {
    const m = f.component && COORDS.exec(f.component);
    if (m && !own.artifacts.has(m[2]) && !(own.groups && own.groups.has(m[1]))) f.thirdParty = true;
  }
  return cmFindings;
}

const targetOf = (f) => f.jcrPath || f.file || f.component || '';
const matchKey = (f) => `${ruleId(f.rule)}|${targetOf(f)}`;

/**
 * Pair a local scan with Cloud Manager's export, by rule and target (the file, or the repository path of a
 * package-level issue); the same line is preferred, then any site of the same rule in the same target.
 *
 * Each Cloud Manager finding gets a `status`: `matched` (predicted locally), `missed` (a locally checked rule the
 * local scan did not flag there: a detection gap), `not-checked-locally`, `third-party` or `not-in-workspace`.
 * Local findings of the Cloud Manager rules with no counterpart are `localOnly`: fixed or added since that scan,
 * or a false positive of the heuristic.
 */
function compareWithCm(localFindings, cmFindings) {
  const local = localFindings.filter((f) => f.source !== 'cloud-manager' && CM_RULES[f.rule]);
  const byKey = new Map();
  for (const f of local) {
    if (!byKey.has(matchKey(f))) byKey.set(matchKey(f), []);
    byKey.get(matchKey(f)).push(f);
  }
  const pairs = new Map();
  const used = new Set();
  for (const exact of [true, false]) {
    for (const c of cmFindings) {
      if (pairs.has(c)) continue;
      const hit = (byKey.get(matchKey(c)) || []).find((l) => !used.has(l) && (!exact || l.line === c.line));
      if (hit) { pairs.set(c, hit); used.add(hit); }
    }
  }
  const statusOf = (c) => {
    if (pairs.has(c)) return 'matched';
    if (c.thirdParty) return 'third-party';
    if (c.missing) return 'not-in-workspace';
    return LOCAL_RULE_IDS.has(ruleId(c.rule)) ? 'missed' : 'not-checked-locally';
  };
  const cm = cmFindings.map((c) => ({ finding: c, status: statusOf(c), local: pairs.get(c) || null }));
  const localOnly = local.filter((l) => !used.has(l));

  const rules = new Map();
  const ruleRow = (f) => {
    const k = ruleId(f.rule);
    if (!rules.has(k)) {
      rules.set(k, { rule: f.rule, type: f.type, cmSeverity: f.cmSeverity, checkedLocally: LOCAL_RULE_IDS.has(k),
        cm: 0, local: 0, matched: 0, missed: 0, notInWorkspace: 0, thirdParty: 0, localOnly: 0, remediation: remediationFor(f) });
    }
    return rules.get(k);
  };
  for (const { finding, status } of cm) {
    const r = ruleRow(finding);
    r.cm += 1;
    if (status === 'matched') r.matched += 1;
    else if (status === 'missed') r.missed += 1;
    else if (status === 'not-in-workspace') r.notInWorkspace += 1;
    else if (status === 'third-party') r.thirdParty += 1;
  }
  for (const f of local) ruleRow(f).local += 1;
  for (const f of localOnly) ruleRow(f).localOnly += 1;
  const order = (r) => SEVERITY_RANK[severityFor(r.type, r.cmSeverity)];
  const byRule = [...rules.values()].sort((a, b) => order(a) - order(b) || b.cm - a.cm || a.rule.localeCompare(b.rule));
  const tally = (s) => cm.filter((x) => x.status === s).length;
  return {
    cm,
    gaps: cm.filter((x) => x.status === 'missed').map((x) => x.finding),
    localOnly,
    matchedLocal: used,
    byRule,
    summary: { cm: cm.length, local: local.length, matched: tally('matched'), missed: tally('missed'), notCheckedLocally: tally('not-checked-locally'),
      thirdParty: tally('third-party'), notInWorkspace: tally('not-in-workspace'), localOnly: localOnly.length },
  };
}
/** Add Cloud Manager's findings; each replaces the local finding it was paired with by `compareWithCm`. */
function mergeCmFindings(findings, cmFindings, comparison = compareWithCm(findings, cmFindings)) {
  for (let i = findings.length - 1; i >= 0; i--) if (comparison.matchedLocal.has(findings[i])) findings.splice(i, 1);
  findings.push(...cmFindings);
  return findings;
}

function groupByRule(findings) {
  const groups = new Map();
  for (const f of findings) {
    const k = `${f.rule}|${f.type}|${f.cmSeverity}|${Boolean(f.thirdParty)}`;
    if (!groups.has(k)) groups.set(k, { rule: f.rule, type: f.type, cmSeverity: f.cmSeverity, message: f.message, fix: f.thirdParty ? THIRD_PARTY_FIX : f.fix, docs: f.docs, thirdParty: Boolean(f.thirdParty), remediation: remediationFor(f), items: [] });
    groups.get(k).items.push(f);
  }
  return [...groups.values()].sort((a, b) => b.items.length - a.items.length || a.rule.localeCompare(b.rule));
}

const SECTIONS = [['gate', 'Fails the gate — fix first'], ['critical', 'Critical — one step from failing'], ['warn', 'Lowers a rating without failing it']];

/** The report's "Cloud Manager scan report" section, from `scan` (with `file`) and the Cloud Manager findings. */
function renderCmScanSection(scan, findings) {
  const c = scan.counts;
  const verdict = (r) => (r.fails ? '**fail**' : 'pass');
  const out = ['## Cloud Manager scan report — actual results of one pipeline run', ''];
  out.push(`From \`${scan.file}\`: ${count(scan.total, 'issue')} — ${count(c.Vulnerability, 'vulnerability', 'vulnerabilities')}, ${count(c.Bug, 'bug')}, ${count(c['Code Smell'], 'code smell')}${c.other ? `, ${c.other} other` : ''}. The ratings are recomputed from this list with Cloud Manager's thresholds. The list is a snapshot of one pipeline run: only the next run confirms a fix.`, '');
  out.push('| Metric | Rating | Fails | Result |', '|---|---|---|---|',
    `| Security | ${scan.ratings.security.rating} | below B | ${verdict(scan.ratings.security)} |`,
    `| Reliability | ${scan.ratings.reliability.rating} | below D | ${verdict(scan.ratings.reliability)} |`,
    '| Maintainability | — | below A | not computable: it depends on the technical-debt ratio, which the export does not contain |', '');
  if (scan.missingFiles) {
    out.push(`> ⚠️ ${count(scan.missingFiles, 'issue')} point${scan.missingFiles === 1 ? 's' : ''} to files that are not in this workspace: the scan is from another commit or branch, or the paths differ. Check out the scanned commit before you fix those.`, '');
  }
  const thirdParty = findings.filter((f) => f.thirdParty).length;
  if (thirdParty) {
    out.push(`> ⚠️ ${count(thirdParty, 'issue')} ${thirdParty === 1 ? 'is' : 'are'} in packages or libraries the project embeds but does not build (third-party). Cloud Manager scores them like your own code, but they are fixed by upgrading or replacing the dependency, not by editing it.`, '');
  }
  const loc = (f) => {
    if (f.file) return `\`${f.file}${f.line ? `:${f.line}` : ''}\``;
    return f.component ? `package \`${f.component}\`` : 'project level';
  };
  // Critical and Major code smells weigh most in the technical debt behind the Maintainability rating.
  const weightySmell = (f) => f.severity === 'info' && f.type === 'Code Smell' && ['Blocker', 'Critical', 'Major'].includes(f.cmSeverity);
  const sections = [
    ...SECTIONS.map(([sev, title]) => [title, findings.filter((f) => f.severity === sev)]),
    ['Critical and Major code smells — Maintainability (pauses the pipeline below A)', findings.filter(weightySmell)],
  ];
  for (const [title, list] of sections) {
    const groups = groupByRule(list);
    if (!groups.length) continue;
    out.push(`### ${title}`, '');
    for (const g of groups) {
      out.push(`- **${g.rule}** — ${g.type}, ${g.cmSeverity} × ${g.items.length}${g.thirdParty ? ' in third-party packages' : ''}. ${sentence(g.message)} Fix: ${g.fix} Remediation: ${routeLabel(g.remediation)}.${g.docs ? ` Rule documentation: ${g.docs}` : ''}`);
      for (const f of g.items.slice(0, LOCATION_LIMIT)) {
        out.push(`  - ${loc(f)}${f.missing ? ' *(not in this workspace)*' : ''}${f.message !== g.message ? ` — ${f.message}` : ''}`);
      }
      if (g.items.length > LOCATION_LIMIT) out.push(`  - … ${g.items.length - LOCATION_LIMIT} more (\`--json\` lists every site)`);
    }
    out.push('');
  }
  const other = groupByRule(findings.filter((f) => f.severity === 'info' && !weightySmell(f)));
  if (other.length) {
    out.push('### Other issues (do not change the Security or Reliability rating)', '');
    out.push(...collapsible(['| Rule | Type | Severity | Issues | Remediation |', '|---|---|---|---|---|'],
      other.map((g) => `| \`${g.rule}\` | ${g.type} | ${g.cmSeverity} | ${g.items.length} | ${routeLabel(g.remediation)} |`), { noun: 'more rules' }), '');
  }
  return out;
}

/**
 * The "Local prediction vs Cloud Manager" section, from `compareWithCm` (`summary`, `byRule`, `gaps`, `localOnly`):
 * how many of the export's issues the local checks predicted, which ones they missed (detection gaps), which
 * rules only Cloud Manager checks, and what only the local scan flags. Fixes are in the scan report section.
 */
function renderComparisonSection(comparison) {
  const s = comparison.summary;
  const loc = (f) => (f.file ? `\`${f.file}${f.line ? `:${f.line}` : ''}\`` : `\`${f.jcrPath || f.component || 'project level'}\``);
  const out = ['## Local prediction vs Cloud Manager', ''];
  out.push(`The local checks predicted **${s.matched} of ${s.cm}** issues of the export. They are a subset of Cloud Manager's rules, so a clean local run never stands in for a pipeline run.`, '');
  out.push(`- Predicted locally: ${s.matched}`,
    `- **Detection gaps** — a rule the precheck checks, at a site it did not flag: ${s.missed}`,
    `- Not checked locally (Cloud Manager only; fix from the export): ${s.notCheckedLocally}`,
    `- In third-party packages or libraries: ${s.thirdParty}`,
    `- In files that are not in this workspace: ${s.notInWorkspace}`,
    `- Flagged locally only (fixed or added since the scan, or a false positive of the heuristic; confirm each): ${s.localOnly}`, '');
  const own = (r) => r.cm - r.thirdParty - r.notInWorkspace;
  const cmOnly = comparison.byRule.filter((r) => !r.checkedLocally && own(r) > 0);
  if (cmOnly.length) out.push(`Rules only Cloud Manager checks: ${cmOnly.map((r) => `\`${r.rule}\` × ${own(r)}`).join(', ')}.`, '');
  const { gaps } = comparison;
  if (gaps.length) {
    out.push('### Detection gaps', '', 'Cloud Manager reported these for a rule the precheck checks, and the local scan did not flag the site. Fix them from the export, and treat the local heuristic as incomplete for that pattern.', '');
    out.push(...collapsible([], gaps.map((f) => `- **${f.rule}** ${loc(f)} — ${f.message}`), { noun: 'more gaps' }), '');
  }
  if (comparison.localOnly.length) {
    out.push('### Flagged locally only', '', 'Not in the export: the code changed since that scan, or the heuristic is wrong here. Open each site before you fix it.', '');
    out.push(...collapsible([], comparison.localOnly.map((f) => `- **${f.rule}** ${loc(f)} — ${f.message}`), { noun: 'more findings' }), '');
  }
  return out;
}

/**
 * Findings of the local precheck as a Cloud Manager issues export (`build_project_issues.csv`): same
 * columns, quoting and CRLF rows, so it can be read, filtered and diffed like the real one. Only rules
 * Cloud Manager reports are written; Java rows carry `CM-Sonar-Build:<path>`, content-package rows the
 * package's `groupId:artifactId:version` (from `packageOf(file)`) and line 0.
 */
function toCmCsv(findings, { createdAt = new Date().toISOString(), packageOf = () => null } = {}) {
  const date = createdAt.replace(/(\.\d+)?Z$/, (m, frac) => `${(frac || '.').padEnd(10, '0')}Z`);
  const rows = findings
    .filter((f) => CM_RULES[f.rule] && f.source !== 'cloud-manager')
    .map((f) => ({ f, cm: CM_RULES[f.rule] }))
    .sort((a, b) => CM_SEVERITIES.indexOf(a.cm.severity) - CM_SEVERITIES.indexOf(b.cm.severity) || byText(a.f.file, b.f.file) || a.f.line - b.f.line)
    .map(({ f, cm }) => {
      const issue = cm.issue ? cm.issue(f) : f.message.replace(/\s*\((?:Blocker|Critical)\)(?=\.?$)/, '');
      const pkg = cm.inPackage ? packageOf(f.file) : null;
      const where = cm.inPackage ? [pkg || '', '0', pkg ? '' : f.file] : [`CM-Sonar-Build:${f.file}`, String(f.line), f.file];
      return [date, where[0], where[1], issue, cm.type, cm.severity, cm.effort, f.rule, cm.tags, docLink(f.rule), where[2]];
    });
  const text = `${[CSV_HEADER, ...rows].map((r) => r.map(csvField).join(',')).join('\r\n')}\r\n`;
  return { text, count: rows.length };
}

module.exports = {
  parseCsv, readCmIssues, mergeCmFindings, renderCmScanSection, toCmCsv, EXECUTOR_FIX, AEM3_FIX, TIMEOUT_FIX, SAFE_PATH,
  CM_RULES, LOCAL_RULE_IDS, cmMeta, severityFor, fixFor, ratingsOf, remediationFor, routeLabel, markThirdParty, compareWithCm,
  renderComparisonSection, repositoryPathIn,
};
