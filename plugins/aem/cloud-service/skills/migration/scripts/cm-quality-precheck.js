/**
 * Cloud Manager code-quality precheck (Branch J)
 *
 * Predicts, before a pipeline runs, the two Cloud Manager Code Quality results
 * that most often fail a migrated project even though its build and unit tests
 * pass:
 *
 *   - **Reliability rating** — Critical category, fails below D, so a single
 *     Blocker bug fails the pipeline and cannot be overridden.
 *   - **Coverage** — Important category, fails below 50%. Cloud Manager computes
 *     it as `(CT + CF + LC) / (2*B + EL)`, which equals
 *     `(covered branches + covered lines) / (branches + lines)` in JaCoCo terms.
 *
 * Cloud Manager builds with `mvn org.jacoco:jacoco-maven-plugin:prepare-agent
 * package`, so the JaCoCo agent, the Surefire `argLine` and the test-skip flags
 * of the project decide whether any coverage is recorded at all.
 *
 * Two modes:
 *
 *   static (default, no Maven, no network)
 *     - Tooling that silently zeroes coverage: Surefire/Failsafe `<argLine>`
 *       without `@{argLine}`, a JaCoCo version older than the build JDK
 *       supports, `skipTests` / `maven.test.skip` / `jacoco.skip`.
 *     - Blocker bugs of the Cloud Manager rule set that migrations introduce:
 *       java:S2095 (resource not closed; on JDK 19+ also an `Executors.newX`
 *       pool that is never closed), java:S2276 (`Thread.sleep` while
 *       holding a lock), java:S2168 (double-checked locking on a non-volatile
 *       field), and the OakPAL index rules IndexType, IndexAsyncProperty,
 *       IndexTikaNode and IndexDamAssetLucene.
 *     - Critical (not gate-failing) bugs: AEM Rules:AEM-3 (a ResourceResolver,
 *       Session or manager field in an OSGi component, servlet or filter) and
 *       BannedPath (content under `/libs`).
 *     - Modules with main Java code but no tests (coverage drag).
 *
 *   --coverage (after `mvn ... prepare-agent package ... report`)
 *     Reads each module's `target/site/jacoco/jacoco.xml`, the Surefire
 *     reports and `target/jacoco.exec`, computes the Cloud Manager coverage
 *     over every module with main Java code (a module without data counts as
 *     fully uncovered, estimated from its sources), and ranks the classes whose
 *     tests would close the gap fastest.
 *
 * The Java checks are heuristics over source text, not SonarQube: every finding
 * is re-confirmed before it is edited. Cloud Manager's own scan stays the
 * authority; the report lists what this precheck does not evaluate.
 *
 * Usage:
 *   node cm-quality-precheck.js <projectRoot> [--coverage] [--target <pct>]
 *                               [--base <git-ref>] [--baseline <migration-runbook.json>]
 *                               [--cm-issues <build_project_issues.csv>] [--csv <file.csv>]
 *                               [--json] [--out <file.md>]
 *
 * With --baseline (the runbook's `cmReadiness`), findings already in the baseline are
 * marked inherited and the status/exit code cover only what was added since.
 *
 * With --cm-issues (the issues CSV of a Cloud Manager pipeline run), every issue of
 * that scan joins the findings and the report recomputes the Security and Reliability
 * ratings from it (see cm-issues-report.js). It cannot be combined with --baseline.
 *
 * With --csv, the findings of the rules Cloud Manager reports are also written in the
 * format of its issues export (`build_project_issues.csv`). It lists only what this
 * precheck checks, so it never stands in for the real export, and cannot be combined
 * with --cm-issues.
 *
 * Exit codes: 0 = no gate failure predicted, 1 = gate failure predicted,
 *             2 = usage error.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const { stripCommentsAndStrings, collectJavaFiles } = require('./input-stream-runner.js');
const { collapsible } = require('./md-collapse.js');
const { isHiddenDir } = require('./workspace-ignore.js');
const {
  readCmIssues, mergeCmFindings, renderCmScanSection, toCmCsv, EXECUTOR_FIX, AEM3_FIX, TIMEOUT_FIX, SAFE_PATH,
  CM_RULES, cmMeta, ratingsOf, markThirdParty, compareWithCm, renderComparisonSection,
} = require('./cm-issues-report.js');
const { checkContentRules, parseVaultXml, vaultValue, lineAt, rel } = require('./cm-content-rules.js');

const GATE_COVERAGE = 50;
const DEFAULT_TARGET = 55;
const SKIP_DIRS = new Set(['node_modules', '.git', 'target', 'dist', 'build', 'out', '.idea', '.vscode']);

// Lowest JaCoCo release with official support for each build JDK (JaCoCo change history).
// JDKs Cloud Manager runs Maven on via .cloudmanager/java-version; 8 is accepted but unsupported for AEM as a Cloud Service.
const CM_BUILD_JDKS = [8, 11, 17, 21, 25];
const JACOCO_MIN_FOR_JDK = [[25, '0.8.14'], [21, '0.8.11'], [17, '0.8.8'], [11, '0.8.3']];

// AutoCloseable types java:S2095 tracks when created with `new` and never closed.
// Openers acquire an OS resource themselves; wrappers only own one when they wrap a local opener.
const OPENER_TYPES = ['FileInputStream', 'FileOutputStream', 'FileReader', 'FileWriter', 'RandomAccessFile', 'ZipFile', 'JarFile', 'Socket', 'ServerSocket'];
const WRAPPER_TYPES = [
  'BufferedReader', 'BufferedWriter', 'BufferedInputStream', 'BufferedOutputStream',
  'InputStreamReader', 'OutputStreamWriter', 'PrintWriter', 'PrintStream',
  'DataInputStream', 'DataOutputStream', 'ObjectInputStream', 'ObjectOutputStream',
  'ZipInputStream', 'ZipOutputStream', 'JarInputStream', 'JarOutputStream',
  'GZIPInputStream', 'GZIPOutputStream', 'Scanner', 'Formatter',
];
const CLOSEABLE_TYPES = [...OPENER_TYPES, ...WRAPPER_TYPES];
const CLOSEABLE_FACTORIES = [
  'Files.newInputStream', 'Files.newOutputStream', 'Files.newBufferedReader', 'Files.newBufferedWriter',
  'Files.lines', 'Files.list', 'Files.walk', 'Files.find', 'Files.newDirectoryStream',
];
// The type SonarQube names in its S2095 message ("close this \"Stream\"").
const FACTORY_RESOURCE_TYPES = {
  'Files.newInputStream': 'InputStream', 'Files.newOutputStream': 'OutputStream',
  'Files.newBufferedReader': 'BufferedReader', 'Files.newBufferedWriter': 'BufferedWriter',
  'Files.lines': 'Stream', 'Files.list': 'Stream', 'Files.walk': 'Stream', 'Files.find': 'Stream',
  'Files.newDirectoryStream': 'DirectoryStream',
};
// ExecutorService extends AutoCloseable from JDK 19, so S2095 then tracks pools created by Executors.
const AUTOCLOSEABLE_EXECUTOR_JDK = 19;
const EXECUTOR_FACTORIES = [
  'newSingleThreadScheduledExecutor', 'newScheduledThreadPool', 'newFixedThreadPool', 'newCachedThreadPool',
  'newSingleThreadExecutor', 'newWorkStealingPool', 'newVirtualThreadPerTaskExecutor', 'newThreadPerTaskExecutor',
];
// AEM Rules:AEM-3 (ThreadSafeFieldCheck): which classes are shared singletons, and which field types are unsafe in them.
const AEM3_ANNOTATIONS = new Set([
  'org.apache.felix.scr.annotations.Component', 'org.osgi.service.component.annotations.Component',
  'org.apache.felix.scr.annotations.sling.SlingServlet', 'org.apache.felix.scr.annotations.sling.SlingFilter',
]);
const AEM3_INTERFACES = new Set(['javax.servlet.Servlet', 'javax.servlet.Filter', 'org.osgi.service.event.EventHandler']);
const AEM3_UNSAFE_TYPES = new Set([
  'org.apache.sling.api.resource.ResourceResolver', 'javax.jcr.Session', 'com.day.cq.wcm.api.PageManager',
  'com.day.cq.wcm.api.components.ComponentManager', 'com.day.cq.wcm.api.designer.Designer', 'com.day.cq.dam.api.AssetManager',
  'com.day.cq.tagging.TagManager', 'com.day.cq.security.UserManager', 'org.apache.jackrabbit.api.security.user.Authorizable',
  'org.apache.jackrabbit.api.security.user.User', 'org.apache.jackrabbit.api.security.user.UserManager',
]);

const SEVERITY_ORDER = { gate: 0, critical: 1, warn: 2, info: 3 };

// ── Small helpers ────────────────────────────────────────────────────────────

function compareVersions(a, b) {
  const pa = String(a).split(/[.-]/).map((x) => parseInt(x, 10)).filter((n) => !Number.isNaN(n));
  const pb = String(b).split(/[.-]/).map((x) => parseInt(x, 10)).filter((n) => !Number.isNaN(n));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

function jdkNumber(v) {
  if (v == null) return null;
  const s = String(v).trim();
  const m = s.match(/^1\.(\d+)/) || s.match(/^(\d+)/);
  return m ? parseInt(m[1], 10) : null;
}

/** `[open, close]` index pairs of every `{ … }` block in stripped Java source. */
function braceBlocks(code) {
  const blocks = [];
  const stack = [];
  for (let i = 0; i < code.length; i++) {
    if (code[i] === '{') stack.push(i);
    else if (code[i] === '}' && stack.length) blocks.push({ open: stack.pop(), close: i, depth: stack.length });
  }
  return blocks;
}

function matchingParen(code, open) {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === '(') depth++;
    else if (code[i] === ')' && --depth === 0) return i;
  }
  return -1;
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function walkFiles(dir, accept, acc = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!isHiddenDir(e.name) && !SKIP_DIRS.has(e.name)) walkFiles(full, accept, acc);
    } else if (e.isFile() && accept(full)) {
      acc.push(full);
    }
  }
  return acc;
}

// ── POM model (text-level; no Maven needed) ──────────────────────────────────

function stripXmlComments(xml) {
  return xml.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
}

/** `{ start, end, text }` of every `<tag>…</tag>` in `xml` (tags of this kind do not nest in a POM). */
function blocksOf(xml, tag) {
  const out = [];
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g');
  let m;
  while ((m = re.exec(xml))) out.push({ start: m.index, end: m.index + m[0].length, text: m[1] });
  return out;
}

function tagValue(xml, tag) {
  const m = xml.match(new RegExp(`<${tag}>\\s*([\\s\\S]*?)\\s*</${tag}>`));
  return m ? m[1] : null;
}

function readPom(file) {
  const xml = stripXmlComments(fs.readFileSync(file, 'utf8'));
  const profiles = blocksOf(xml, 'profile').map((p) => ({
    ...p,
    id: tagValue(p.text, 'id') || '(unnamed)',
    activeByDefault: /<activeByDefault>\s*true\s*<\/activeByDefault>/.test(p.text),
  }));
  const pluginManagement = blocksOf(xml, 'pluginManagement');
  const pluginBlocks = blocksOf(xml, 'plugin');
  const inRange = (ranges, i) => ranges.find((r) => i >= r.start && i < r.end) || null;
  const mainProps = {};
  for (const b of blocksOf(xml, 'properties')) {
    if (inRange(profiles, b.start) || inRange(pluginBlocks, b.start)) continue;
    const re = /<([\w.-]+)>\s*([^<]*?)\s*<\/\1>/g;
    let m;
    while ((m = re.exec(b.text))) mainProps[m[1]] = m[2];
    const empty = /<([\w.-]+)\s*\/>/g;
    while ((m = empty.exec(b.text))) mainProps[m[1]] = '';
  }
  const plugins = pluginBlocks.map((p) => ({
    ...p,
    artifactId: tagValue(p.text, 'artifactId'),
    version: tagValue(p.text.replace(/<dependencies>[\s\S]*?<\/dependencies>/, ''), 'version'),
    profile: inRange(profiles, p.start),
    managed: Boolean(inRange(pluginManagement, p.start)),
    line: lineAt(xml, p.start),
  }));
  return { file, dir: path.dirname(file), xml, profiles, mainProps, plugins };
}

function collectPoms(root) {
  return walkFiles(root, (f) => path.basename(f) === 'pom.xml').map(readPom);
}

/** Properties visible to `pom`: every ancestor pom inside the project, nearest last (wins). */
function propsFor(pom, poms) {
  const chain = poms
    .filter((p) => pom.dir === p.dir || pom.dir.startsWith(p.dir + path.sep))
    .sort((a, b) => a.dir.length - b.dir.length);
  return Object.assign({}, ...chain.map((p) => p.mainProps));
}

function resolve(value, props, depth = 0) {
  if (value == null || depth > 5) return value;
  const out = String(value).replace(/\$\{([\w.-]+)\}/g, (m, k) => (k in props ? props[k] : m));
  return out === value ? out : resolve(out, props, depth + 1);
}

// POM sections whose <artifactId>, <groupId> and <version> are not the module's own.
const OWN_SECTIONS = /<(parent|dependencies|dependencyManagement|build|profiles|reporting|repositories|pluginRepositories|distributionManagement|modules|properties)\b[\s\S]*?<\/\1>/g;

/** Maps a project-relative file to `groupId:artifactId:version` of its nearest Maven module, as Cloud Manager names content packages. */
function packageCoordinates(root, poms) {
  return (file) => {
    const dir = path.dirname(path.join(root, ...file.split('/')));
    const pom = poms.filter((p) => dir === p.dir || dir.startsWith(p.dir + path.sep)).sort((a, b) => b.dir.length - a.dir.length)[0];
    if (!pom) return null;
    const parent = blocksOf(pom.xml, 'parent')[0];
    const own = pom.xml.replace(OWN_SECTIONS, '');
    const pick = (tag) => tagValue(own, tag) || (parent ? tagValue(parent.text, tag) : null);
    const coords = [pick('groupId'), tagValue(own, 'artifactId'), pick('version')];
    if (coords.some((c) => !c)) return null;
    const props = { ...propsFor(pom, poms), 'project.groupId': coords[0], 'project.artifactId': coords[1], 'project.version': coords[2] };
    return coords.map((c) => resolve(c, props)).join(':');
  };
}

// ── Static checks: build tooling ─────────────────────────────────────────────

function detectJdk(root, poms) {
  const javaVersionFile = path.join(root, '.cloudmanager', 'java-version');
  const raw = fs.existsSync(javaVersionFile) ? fs.readFileSync(javaVersionFile, 'utf8').trim() : null;
  // Cloud Manager reads only a bare major version it ships a JDK for; anything else leaves Maven on JDK 8.
  const cloudManager = raw != null && CM_BUILD_JDKS.includes(Number(raw)) ? Number(raw) : null;
  let compiler = null;
  for (const pom of poms) {
    const props = propsFor(pom, poms);
    const candidates = ['maven.compiler.release', 'maven.compiler.target', 'maven.compiler.source', 'java.version']
      .map((k) => props[k]);
    for (const p of pom.plugins.filter((x) => x.artifactId === 'maven-compiler-plugin')) {
      candidates.push(tagValue(p.text, 'release'), tagValue(p.text, 'target'), tagValue(p.text, 'source'));
    }
    for (const c of candidates) {
      const n = jdkNumber(resolve(c, props));
      if (n && (!compiler || n > compiler)) compiler = n;
    }
  }
  return { cloudManager, cloudManagerFile: raw, compiler, effective: cloudManager || compiler };
}

const suggestedJdk = (compiler) => [21, 25].find((v) => !compiler || v >= compiler) || 21;

/** `.cloudmanager/java-version`: without a supported value Cloud Manager builds on JDK 8 and the build fails before code scanning. */
function checkJavaVersion(jdk) {
  const at = { file: '.cloudmanager/java-version', line: null };
  const value = suggestedJdk(jdk.compiler);
  const fix = `Set .cloudmanager/java-version to the bare major version \`${value}\` (21 is the default AEM runtime; 11, 17 and 25 are also accepted, and 25 opts the environment into the Java 25 runtime). Confirm the version with the user: it is the build JDK.`;
  if (jdk.cloudManagerFile == null) {
    return [{ rule: 'cm-java-version-missing', severity: 'gate', ...at,
      message: `There is no .cloudmanager/java-version, so Cloud Manager runs Maven on JDK 8, which AEM as a Cloud Service no longer supports${jdk.compiler > 8 ? `, and which cannot compile this project's Java ${jdk.compiler} target: the build fails before code scanning` : ''}.`, fix }];
  }
  if (!jdk.cloudManager || jdk.cloudManager === 8) {
    return [{ rule: 'cm-java-version-invalid', severity: 'gate', ...at,
      message: `.cloudmanager/java-version contains \`${jdk.cloudManagerFile}\`; ${jdk.cloudManager === 8 ? 'JDK 8 is no longer supported for AEM as a Cloud Service' : 'Cloud Manager ignores anything but 11, 17, 21 or 25 and builds on JDK 8'}.`, fix }];
  }
  if (jdk.compiler && jdk.compiler > jdk.cloudManager) {
    return [{ rule: 'cm-java-version-invalid', severity: 'gate', ...at,
      message: `The project compiles for Java ${jdk.compiler}, but .cloudmanager/java-version makes Cloud Manager build on JDK ${jdk.cloudManager}, which cannot compile it.`, fix }];
  }
  return [];
}

const PUBLIC_REPOSITORY = /^https:\/\/(?:repo1?\.maven\.org|repo\.maven\.apache\.org|repo\.adobe\.com|downloads\.experiencecloud\.adobe\.com)\//;
const INTERNAL_HOST = /nexus|artifactory|jfrog|\.(?:local|internal|corp|lan)(?::|\/|$)|^https?:\/\/(?:\d+\.){3}\d+|^https?:\/\/[^./:]+(?::|\/|$)/i;

/**
 * Repositories declared in the poms that Cloud Manager cannot use as declared: plain HTTP (Maven blocks it), and
 * private repositories (Nexus, Artifactory, internal hosts) without a matching server in .cloudmanager/maven/settings.xml.
 */
function checkMavenRepositories(root, poms) {
  const settingsFile = path.join(root, '.cloudmanager', 'maven', 'settings.xml');
  const settings = fs.existsSync(settingsFile) ? stripXmlComments(fs.readFileSync(settingsFile, 'utf8')) : '';
  const servers = new Set(blocksOf(settings, 'server').map((b) => tagValue(b.text, 'id')).filter(Boolean));
  const findings = [];
  for (const pom of poms) {
    const props = propsFor(pom, poms);
    for (const tag of ['repository', 'pluginRepository']) {
      for (const b of blocksOf(pom.xml, tag)) {
        const id = tagValue(b.text, 'id');
        const url = resolve(tagValue(b.text, 'url'), props);
        if (!url || PUBLIC_REPOSITORY.test(url)) continue;
        const at = { file: rel(root, pom.file), line: lineAt(pom.xml, b.start) };
        if (/^http:\/\//i.test(url)) {
          findings.push({ rule: 'cm-maven-repository', severity: 'gate', ...at,
            message: `Repository \`${id || url}\` uses plain HTTP (${url}); Maven blocks external HTTP repositories, so Cloud Manager cannot download from it.`,
            fix: 'Switch the repository URL to its HTTPS endpoint.' });
        } else if (INTERNAL_HOST.test(url) && !(id && servers.has(id))) {
          findings.push({ rule: 'cm-maven-repository', severity: 'gate', ...at,
            message: `Repository \`${id || url}\` (${url}) looks private, and .cloudmanager/maven/settings.xml has no \`<server>\` with id \`${id || '?'}\`: a local build that uses your own ~/.m2/settings.xml passes, but Cloud Manager's build cannot authenticate.`,
            fix: `Add .cloudmanager/maven/settings.xml with \`<servers><server><id>${id || '<repository id>'}</id><username>…</username><password>\${env.CUSTOM_…_PASSWORD}</password></server></servers>\`, and ask the user to set the password as a secret pipeline variable (\`aio cloudmanager:set-pipeline-variables <pipelineId> --secret CUSTOM_…_PASSWORD …\`). Never write the password into the repository. Server ids starting with \`adobe\` or \`cloud-manager\` are reserved. Cloud Manager cannot reach a repository that is only reachable on the customer's network.` });
        }
      }
    }
  }
  for (const b of blocksOf(settings, 'server')) {
    const password = tagValue(b.text, 'password');
    if (password && !/^\$\{env\.[\w.]+\}$/.test(password.trim())) {
      findings.push({ rule: 'cm-maven-repository', severity: 'gate', file: '.cloudmanager/maven/settings.xml', line: lineAt(settings, b.start),
        message: `Server \`${tagValue(b.text, 'id')}\` in .cloudmanager/maven/settings.xml has a literal password committed to Git.`,
        fix: 'Replace it with `${env.CUSTOM_…_PASSWORD}`, set that secret pipeline variable, and rotate the exposed password.' });
    }
  }
  return findings;
}

function checkTooling(root, poms, jdk) {
  const findings = [];
  const add = (f) => findings.push(f);

  // JaCoCo version and property names (prepare-agent may set a custom propertyName).
  const jacocoPlugins = [];
  const agentProps = new Set(['argLine']);
  for (const pom of poms) {
    const props = propsFor(pom, poms);
    for (const p of pom.plugins.filter((x) => x.artifactId === 'jacoco-maven-plugin')) {
      jacocoPlugins.push({ pom, plugin: p, version: resolve(p.version, props) });
      const name = tagValue(p.text, 'propertyName');
      if (name) agentProps.add(resolve(name, props));
      if (/<skip>\s*true\s*<\/skip>/.test(p.text) && !p.profile) {
        add({ rule: 'jacoco-skipped', severity: 'gate', file: rel(root, pom.file), line: p.line,
          message: 'jacoco-maven-plugin is configured with `<skip>true</skip>`: no coverage is recorded, so Cloud Manager measures 0%.',
          fix: 'Remove the skip (or move it into a profile Cloud Manager does not activate).' });
      }
    }
  }
  const min = jdk.effective ? (JACOCO_MIN_FOR_JDK.find(([j]) => jdk.effective >= j) || [])[1] : null;
  for (const { pom, plugin, version } of jacocoPlugins) {
    if (min && version && /^\d/.test(version) && compareVersions(version, min) < 0) {
      add({ rule: 'jacoco-too-old', severity: 'gate', file: rel(root, pom.file), line: plugin.line,
        message: `jacoco-maven-plugin ${version} predates JDK ${jdk.effective} support (needs ${min}+). The agent fails to instrument classes, tests still pass, and coverage reads 0%.`,
        fix: `Set the jacoco-maven-plugin version to ${min} or later (the latest release is preferred).` });
    }
  }
  if (poms.length) findings.push(...checkJavaVersion(jdk));
  findings.push(...checkMavenRepositories(root, poms));

  // argLine: a literal <argLine> replaces the JaCoCo agent argument unless it carries @{argLine}.
  for (const pom of poms) {
    const props = propsFor(pom, poms);
    for (const p of pom.plugins.filter((x) => ['maven-surefire-plugin', 'maven-failsafe-plugin'].includes(x.artifactId))) {
      const rawArgLine = tagValue(p.text, 'argLine');
      if (rawArgLine == null) continue;
      const argLine = rawArgLine.replace(/\s+/g, ' ').trim();
      const late = [...agentProps].some((n) => argLine.includes(`@{${n}}`));
      if (late) continue;
      const early = [...agentProps].find((n) => argLine.includes(`\${${n}}`));
      const unit = p.artifactId === 'maven-surefire-plugin';
      const inactiveProfile = p.profile && !p.profile.activeByDefault;
      if (inactiveProfile) {
        add({ rule: 'argline-drops-jacoco-agent', severity: 'info', file: rel(root, pom.file), line: p.line,
          message: `Profile '${p.profile.id}' sets a ${p.artifactId} \`<argLine>\` without \`@{argLine}\`; harmless unless the Cloud Manager build activates that profile.`,
          fix: 'No change needed if the profile stays inactive in Cloud Manager.' });
        continue;
      }
      if (early && !(early in props)) {
        add({ rule: 'argline-early-evaluation', severity: 'warn', file: rel(root, pom.file), line: p.line,
          message: `${p.artifactId} uses \`\${${early}}\`; this works only while no \`<${early}>\` property is declared in any pom.`,
          fix: `Use \`@{${early}}\` (late evaluation), as the JaCoCo documentation recommends.` });
        continue;
      }
      add({ rule: 'argline-drops-jacoco-agent', severity: unit ? 'gate' : 'warn', file: rel(root, pom.file), line: p.line,
        message: `${p.artifactId} sets \`<argLine>${argLine}</argLine>\` without \`@{argLine}\`: it replaces the JaCoCo agent argument, so ${unit ? 'unit tests run uninstrumented and Cloud Manager measures 0% coverage' : 'integration tests run uninstrumented'}.`,
        fix: `Prefix the JaCoCo argument: \`<argLine>@{argLine} ${argLine.replace(/\$\{argLine\}\s*/, '')}</argLine>\`, and declare an empty \`<argLine></argLine>\` property so builds without JaCoCo still start.` });
    }
  }

  // Test and coverage skip switches.
  const switches = { skipTests: 'skips unit tests', 'maven.test.skip': 'skips compiling and running tests', 'jacoco.skip': 'disables the JaCoCo agent' };
  for (const pom of poms) {
    for (const [key, effect] of Object.entries(switches)) {
      if (String(pom.mainProps[key]).trim() === 'true') {
        add({ rule: 'tests-skipped', severity: 'gate', file: rel(root, pom.file), line: lineAt(pom.xml, pom.xml.indexOf(`<${key}>`)),
          message: `\`<${key}>true</${key}>\` in the main \`<properties>\` ${effect} in every Cloud Manager build: coverage reads 0%.`,
          fix: `Remove the property, or move it into a profile developers activate explicitly.` });
      }
      for (const prof of pom.profiles) {
        if (new RegExp(`<${escapeRe(key)}>\\s*true\\s*</${escapeRe(key)}>`).test(prof.text)) {
          add({ rule: 'tests-skipped', severity: prof.activeByDefault ? 'gate' : 'info', file: rel(root, pom.file), line: lineAt(pom.xml, prof.start),
            message: `Profile '${prof.id}' sets ${key}=true${prof.activeByDefault ? ' and is activeByDefault, so Cloud Manager builds with it' : '; harmless unless the Cloud Manager build activates it'}.`,
            fix: prof.activeByDefault ? 'Drop activeByDefault or the skip from that profile.' : 'No change needed if the profile stays inactive in Cloud Manager.' });
        }
      }
    }
    const props = propsFor(pom, poms);
    for (const p of pom.plugins.filter((x) => x.artifactId === 'maven-surefire-plugin' && !x.profile)) {
      for (const tag of ['skip', 'skipTests']) {
        const v = tagValue(p.text, tag);
        // `${skipTests}` resolving to true is already reported on the property itself.
        const viaSwitch = v != null && Object.keys(switches).some((k) => v.includes(`\${${k}}`));
        if (v != null && !viaSwitch && String(resolve(v, props)).trim() === 'true') {
          add({ rule: 'tests-skipped', severity: 'gate', file: rel(root, pom.file), line: p.line,
            message: `maven-surefire-plugin \`<${tag}>\` resolves to true: no unit test runs in Cloud Manager.`,
            fix: `Remove \`<${tag}>\` from the Surefire configuration.` });
        }
      }
      if (/<testFailureIgnore>\s*true\s*<\/testFailureIgnore>/.test(p.text)) {
        add({ rule: 'test-failures-ignored', severity: 'warn', file: rel(root, pom.file), line: p.line,
          message: 'Surefire testFailureIgnore=true hides failing tests; their lines count as uncovered.',
          fix: 'Fix or delete the failing tests, then remove testFailureIgnore.' });
      }
    }
  }
  return findings;
}

// ── Static checks: Java Blocker bugs ─────────────────────────────────────────

/** Estimated executable lines of a Java file (conservative stand-in for Sonar's lines_to_cover). */
function estimateExecutableLines(src) {
  const code = stripCommentsAndStrings(src);
  let n = 0;
  for (const raw of code.split('\n')) {
    const line = raw.trim();
    if (!line || /^(package|import)\b/.test(line) || /^@\w+(\(.*\))?$/.test(line) || /^[{}();,\s]*$/.test(line)) continue;
    if (/^(if|else|for|while|do|switch|case|default|try|catch|finally|return|throw|break|continue)\b/.test(line)) { n++; continue; }
    if (!line.includes(';')) continue;
    // Field or abstract-method declarations without an initializer carry no executable code.
    if (!line.includes('=') && !line.includes('(') && /^[\w\s<>,?.\[\]]+;$/.test(line)) continue;
    n++;
  }
  return n;
}

function enclosingScope(blocks, idx) {
  // The depth-1 block (a top-level type's member body) bounds where a local resource can be closed.
  const containing = blocks.filter((b) => b.open < idx && idx < b.close).sort((a, b) => a.depth - b.depth);
  return containing[1] || containing[0] || null;
}

function inRegion(regions, idx) {
  return regions.some((r) => idx > r.open && idx < r.close);
}

function twrHeaders(code) {
  const out = [];
  const re = /\btry\s*\(/g;
  let m;
  while ((m = re.exec(code))) {
    const open = m.index + m[0].length - 1;
    out.push({ open, close: matchingParen(code, open) });
  }
  return out;
}

const NEW_CLOSEABLE_RE = new RegExp(`\\bnew\\s+(?:java\\.[\\w.]+\\.)?(${CLOSEABLE_TYPES.join('|')})\\s*\\(`, 'g');
const FACTORY_RE = new RegExp(`\\b(${CLOSEABLE_FACTORIES.map(escapeRe).join('|')})\\s*\\(`, 'g');
const EXECUTOR_RE = new RegExp(`\\bExecutors\\s*\\.\\s*(${EXECUTOR_FACTORIES.join('|')})\\s*\\(`, 'g');
const OWNER_WRAPPER_RE = new RegExp(`\\bnew\\s+(?:java\\.[\\w.]+\\.)?(?:${CLOSEABLE_TYPES.join('|')})\\s*$`);
// A wrapper argument that opens something locally: an opener, a Files factory, or a File/Path.
const LOCAL_OPEN_RE = new RegExp(`\\bnew\\s+(?:java\\.[\\w.]+\\.)?(?:${OPENER_TYPES.join('|')}|File)\\s*\\(|\\bFiles\\s*\\.\\s*\\w+\\s*\\(|\\bPaths\\s*\\.\\s*get\\s*\\(|\\bPath\\s*\\.\\s*of\\s*\\(`);
const WRAPPER_SET = new Set(WRAPPER_TYPES);

function opensLocally(args) {
  // A leading string literal is a file name: new PrintWriter("out.txt").
  return LOCAL_OPEN_RE.test(args) || args.trim().startsWith('"');
}

/** Whether `idx` sits directly in a type body (a field initializer), not in a method, lambda or initializer block. */
function inTypeBody(code, blocks, idx) {
  const inner = blocks.filter((b) => b.open < idx && idx < b.close).sort((a, b) => b.open - a.open)[0];
  if (!inner) return true;
  const header = code.slice(Math.max(code.lastIndexOf(';', inner.open - 1), code.lastIndexOf('{', inner.open - 1), code.lastIndexOf('}', inner.open - 1)) + 1, inner.open);
  return /\b(?:class|interface|enum|record)\b/.test(header)
    || (/\bnew\s+[\w.$]+\s*(?:<[^{}]*>)?\s*\([^{}]*\)\s*$/.test(header) && !/\b(?:if|while|for|switch|synchronized|catch)\s*\(/.test(header));
}

/**
 * java:S2095 candidates: closeable resources created with `new`/a Files factory and never closed.
 * With `executors` (build JDK 19+), also thread pools created by `Executors` and never closed.
 */
function findUnclosedResources(code, { executors = false } = {}) {
  const sites = [];
  const blocks = braceBlocks(code);
  const twr = twrHeaders(code);
  const candidates = [];
  let m;
  NEW_CLOSEABLE_RE.lastIndex = 0;
  while ((m = NEW_CLOSEABLE_RE.exec(code))) candidates.push({ idx: m.index, type: m[1], resourceType: m[1], paren: m.index + m[0].length - 1 });
  FACTORY_RE.lastIndex = 0;
  while ((m = FACTORY_RE.exec(code))) candidates.push({ idx: m.index, type: m[1], resourceType: FACTORY_RESOURCE_TYPES[m[1]], paren: m.index + m[0].length - 1 });
  if (executors) {
    EXECUTOR_RE.lastIndex = 0;
    while ((m = EXECUTOR_RE.exec(code))) {
      const type = m[1].includes('Scheduled') ? 'ScheduledExecutorService' : 'ExecutorService';
      candidates.push({ idx: m.index, type, resourceType: type, paren: m.index + m[0].length - 1, executor: true });
    }
  }

  for (const c of candidates) {
    if (inRegion(twr, c.idx)) continue;
    if (inTypeBody(code, blocks, c.idx)) continue; // field initializer: closed by its owner's lifecycle
    // A wrapper around a caller-owned stream does not own it; closing it would close the caller's stream.
    if (WRAPPER_SET.has(c.type) && !opensLocally(code.slice(c.paren + 1, matchingParen(code, c.paren)))) continue;
    // Wrapped by another closeable constructor: the wrapper owns (and closes) it.
    let depth = 0;
    let parenOpen = -1;
    for (let i = c.idx - 1; i >= 0; i--) {
      const ch = code[i];
      if (ch === ')') depth++;
      else if (ch === '(') { if (depth === 0) { parenOpen = i; break; } depth--; } else if ((ch === ';' || ch === '{' || ch === '}') && depth === 0) break;
    }
    if (parenOpen > 0 && OWNER_WRAPPER_RE.test(code.slice(Math.max(0, parenOpen - 120), parenOpen))) continue;
    // A pool handed straight to another API (CompletableFuture.runAsync(task, pool)) is that API's to manage.
    if (c.executor && parenOpen > 0) continue;

    const stmtStart = Math.max(code.lastIndexOf(';', c.idx), code.lastIndexOf('{', c.idx), code.lastIndexOf('}', c.idx)) + 1;
    const before = code.slice(stmtStart, c.idx);
    if (/\breturn\s*$/.test(before)) continue;
    const scope = enclosingScope(blocks, c.idx);
    const body = scope ? code.slice(c.idx, scope.close) : code.slice(c.idx);
    const assign = before.match(/(?:(this)\s*\.\s*)?([A-Za-z_$][\w$]*)\s*=\s*$/);
    if (assign) {
      const v = assign[2];
      const vr = escapeRe(v);
      const declaredLocally = new RegExp(`[\\w>\\]]\\s+${vr}\\s*=\\s*$`).test(before)
        || (scope && new RegExp(`[\\w>\\]]\\s+${vr}\\s*[=;]`).test(code.slice(scope.open, stmtStart)));
      if (assign[1] || !declaredLocally) continue; // field: closed by its owner's lifecycle
      const handled = new RegExp(
        `\\b${vr}\\s*\\.\\s*close\\s*\\(|closeQuietly\\s*\\(\\s*${vr}\\b|\\breturn\\s+${vr}\\b|\\btry\\s*\\([^)]*\\b${vr}\\b|=\\s*${vr}\\s*;|\\bnew\\s+\\w+\\s*\\([^;]*\\b${vr}\\b`,
      ).test(body);
      if (handled) continue;
      sites.push({ idx: c.idx, type: c.type, resourceType: c.resourceType, executor: Boolean(c.executor), variable: v });
    } else {
      sites.push({ idx: c.idx, type: c.type, resourceType: c.resourceType, executor: Boolean(c.executor), variable: null });
    }
  }
  return sites;
}

/** Bodies of `synchronized` blocks and methods. */
function synchronizedRegions(code) {
  const regions = [];
  const re = /\bsynchronized\b/g;
  let m;
  while ((m = re.exec(code))) {
    let i = m.index + m[0].length;
    while (/\s/.test(code[i] || '')) i++;
    let open;
    if (code[i] === '(') {
      const close = matchingParen(code, i);
      open = close < 0 ? -1 : code.indexOf('{', close);
    } else {
      const brace = code.indexOf('{', i);
      const semi = code.indexOf(';', i);
      open = brace >= 0 && (semi < 0 || brace < semi) ? brace : -1;
    }
    if (open < 0) continue;
    let depth = 0;
    for (let k = open; k < code.length; k++) {
      if (code[k] === '{') depth++;
      else if (code[k] === '}' && --depth === 0) { regions.push({ open, close: k }); break; }
    }
  }
  return regions;
}

/** Explicit (simple name → FQN) and wildcard (`pkg.*`) non-static imports of one source. */
function javaImports(code) {
  const explicit = new Map();
  const wildcards = [];
  const re = /\bimport\s+(static\s+)?([\w$.]+?)(\.\*)?\s*;/g;
  let m;
  while ((m = re.exec(code))) {
    if (m[1]) continue;
    if (m[3]) wildcards.push(m[2]);
    else explicit.set(m[2].slice(m[2].lastIndexOf('.') + 1), m[2]);
  }
  return { explicit, wildcards };
}

/** FQN of `name` when it is written qualified, imported, or reachable through a wildcard import as one of `known`. */
function resolveJavaType(name, imports, known) {
  if (name.includes('.')) return name;
  if (imports.explicit.has(name)) return imports.explicit.get(name);
  return imports.wildcards.map((p) => `${p}.${name}`).find((f) => known.has(f)) || null;
}

const CLASS_MODIFIERS = new Set(['public', 'protected', 'private', 'abstract', 'static', 'final', 'strictfp', 'sealed']);

/** Annotation names written before the declaration keyword at `idx`, skipping modifiers and annotation arguments. */
function annotationsBefore(code, idx) {
  const names = [];
  let i = idx - 1;
  const skipWs = () => { while (i >= 0 && /\s/.test(code[i])) i--; };
  const readName = () => { const end = i + 1; while (i >= 0 && /[\w$.]/.test(code[i])) i--; return code.slice(i + 1, end); };
  for (;;) {
    skipWs();
    let annotated = false;
    if (code[i] === ')') {
      for (let depth = 0; i >= 0; i--) {
        if (code[i] === ')') depth++;
        else if (code[i] === '(' && --depth === 0) break;
      }
      i--;
      skipWs();
      annotated = true;
    }
    if (i < 0 || !/[\w$]/.test(code[i])) break;
    const word = readName();
    skipWs();
    if (code[i] === '@') { names.push(word); i--; continue; }
    if (annotated || !CLASS_MODIFIERS.has(word)) break;
  }
  return names;
}

/** Fully qualified field type of one class-body member declaration, or null for methods, generics and arrays. */
function fieldType(code, from, to, imports) {
  let i = from;
  const skipWs = () => { while (i < to && /\s/.test(code[i])) i++; };
  skipWs();
  const start = i;
  for (;;) {
    skipWs();
    if (code[i] === '@') {
      i++;
      while (i < to && /[\w$.]/.test(code[i])) i++;
      skipWs();
      if (code[i] === '(') i = matchingParen(code, i) + 1;
      continue;
    }
    const mod = /^(?:private|protected|public|static|final|transient|volatile)\b/.exec(code.slice(i, to));
    if (!mod) break;
    i += mod[0].length;
  }
  const decl = /^([A-Za-z_$][\w$.]*)\s*([^=]*)/.exec(code.slice(i, to));
  if (!decl || /[([<]/.test(decl[2]) || !/^[A-Za-z_$]/.test(decl[2])) return null;
  const fqn = resolveJavaType(decl[1], imports, AEM3_UNSAFE_TYPES);
  return fqn ? { fqn, start } : null;
}

/** AEM-3 candidates: direct fields of OSGi components, Sling servlets/filters, servlets, filters and event handlers whose type is not thread safe. */
function findThreadUnsafeFields(code) {
  const imports = javaImports(code);
  const closeOf = new Map(braceBlocks(code).map((b) => [b.open, b.close]));
  const out = [];
  const classRe = /(^|[^.\w$])class\s+[A-Za-z_$][\w$]*/g;
  let m;
  while ((m = classRe.exec(code))) {
    const keyword = m.index + m[1].length;
    let open = m.index + m[0].length;
    for (let depth = 0; open < code.length && !(code[open] === '{' && depth === 0); open++) {
      if (code[open] === '(') depth++;
      else if (code[open] === ')') depth--;
    }
    const close = closeOf.get(open);
    if (close === undefined) continue;
    const header = code.slice(m.index + m[0].length, open);
    const impl = /\bimplements\b([\s\S]*?)(?:\bpermits\b|$)/.exec(header);
    const interfaces = impl ? impl[1].replace(/<[^<>]*>/g, '').split(',').map((s) => s.trim()).filter(Boolean) : [];
    const shared = annotationsBefore(code, keyword).some((a) => AEM3_ANNOTATIONS.has(resolveJavaType(a, imports, AEM3_ANNOTATIONS)))
      || interfaces.some((t) => AEM3_INTERFACES.has(resolveJavaType(t, imports, AEM3_INTERFACES)));
    if (!shared) continue;
    let segStart = open + 1;
    let assigned = false;
    for (let i = open + 1, paren = 0; i < close; i++) {
      const c = code[i];
      if (c === '(') paren++;
      else if (c === ')') paren--;
      if (paren > 0 || c === ')') continue;
      if (c === '=') assigned = true;
      else if (c === '{') {
        i = closeOf.get(i) ?? close;
        if (!assigned) { segStart = i + 1; }
      } else if (c === ';') {
        const f = fieldType(code, segStart, i, imports);
        if (f && AEM3_UNSAFE_TYPES.has(f.fqn)) out.push({ idx: f.start, fqn: f.fqn });
        segStart = i + 1;
        assigned = false;
      }
    }
  }
  return out;
}

/** Blocker (and Critical) bug candidates in one Java source; `jdk` is the build JDK, which decides whether executors are AutoCloseable. */
function scanJavaBlockers(src, { jdk = null } = {}) {
  const code = stripCommentsAndStrings(src);
  const out = [];
  for (const s of findUnclosedResources(code, { executors: jdk >= AUTOCLOSEABLE_EXECUTOR_JDK })) {
    const what = s.variable ? `${s.type} '${s.variable}' is never closed on this path` : `${s.type} is created inline and never closed`;
    out.push({ rule: 'java:S2095', line: lineAt(code, s.idx), resourceType: s.resourceType,
      message: s.executor
        ? `${what} (Blocker: "Resources should be closed"; ExecutorService is AutoCloseable on JDK ${AUTOCLOSEABLE_EXECUTOR_JDK}+).`
        : `${what} (Blocker: "Resources should be closed").`,
      fix: s.executor ? EXECUTOR_FIX : 'Open it in a try-with-resources header.' });
  }
  const sync = synchronizedRegions(code);
  const sleepRe = /\bThread\s*\.\s*sleep\s*\(/g;
  let m;
  while ((m = sleepRe.exec(code))) {
    if (inRegion(sync, m.index)) {
      out.push({ rule: 'java:S2276', line: lineAt(code, m.index),
        message: 'Thread.sleep(...) while holding a lock (Blocker).',
        fix: 'Sleep outside the synchronized region, or wait on the monitor (lock.wait(timeout)). In a migrated job, prefer a Sling Job retry over sleeping.' });
    }
  }
  const dcl = /\bif\s*\(\s*(?:this\s*\.\s*)?([A-Za-z_$][\w$]*)\s*==\s*null\s*\)\s*\{?\s*synchronized\s*\([^)]*\)\s*\{\s*if\s*\(\s*(?:this\s*\.\s*)?\1\s*==\s*null\s*\)/g;
  while ((m = dcl.exec(code))) {
    const field = escapeRe(m[1]);
    if (new RegExp(`\\bvolatile\\b[^;=(){}]*\\b${field}\\s*[;=]`).test(code)) continue;
    out.push({ rule: 'java:S2168', line: lineAt(code, m.index),
      message: `Double-checked locking on non-volatile field '${m[1]}' (Blocker).`,
      fix: 'Declare the field volatile, or use a holder class / eager initialization.' });
  }
  for (const f of findThreadUnsafeFields(code)) {
    out.push({ rule: 'AEM Rules:AEM-3', severity: 'critical', line: lineAt(code, f.idx), fieldType: f.fqn,
      message: `Usage of ${f.fqn} as a field is not thread safe.`, fix: AEM3_FIX });
  }
  return out;
}

// ── Static checks: Java vulnerabilities and AEM rules ────────────────────────

// Find Security Bugs path-traversal sinks: constructor or method, the JVM signature Cloud Manager prints, and which
// arguments are file names. `first` marks a sink whose first argument may also be a File (only the name is checked then).
const FS = 'Ljava/lang/String;';
const PATH_SINKS = {
  File: { kind: 'IN', sig: (n, firstIsFile) => `java/io/File.<init>(${n === 1 ? FS : `${firstIsFile ? 'Ljava/io/File;' : FS}${FS}`})V`, first: true },
  FileInputStream: { kind: 'IN', stringOnly: true, sig: () => `java/io/FileInputStream.<init>(${FS})V` },
  FileReader: { kind: 'IN', stringOnly: true, sig: () => `java/io/FileReader.<init>(${FS})V` },
  RandomAccessFile: { kind: 'IN', stringOnly: true, args: 1, sig: () => `java/io/RandomAccessFile.<init>(${FS}${FS})V` },
  FileOutputStream: { kind: 'OUT', stringOnly: true, args: 1, sig: (n) => `java/io/FileOutputStream.<init>(${FS}${n > 1 ? 'Z' : ''})V` },
  FileWriter: { kind: 'OUT', stringOnly: true, args: 1, sig: (n) => `java/io/FileWriter.<init>(${FS}${n > 1 ? 'Z' : ''})V` },
  'Paths.get': { kind: 'IN', sig: () => `java/nio/file/Paths.get(${FS}[${FS})Ljava/nio/file/Path;` },
  'Path.of': { kind: 'IN', sig: () => `java/nio/file/Path.of(${FS}[${FS})Ljava/nio/file/Path;` },
  'File.createTempFile': { kind: 'IN', args: 2, sig: (n) => `java/io/File.createTempFile(${FS}${FS}${n > 2 ? 'Ljava/io/File;' : ''})Ljava/io/File;` },
};
const PATH_SINK_RE = /\bnew\s+(?:java\.io\.)?(File|FileInputStream|FileReader|RandomAccessFile|FileOutputStream|FileWriter)\s*\(|\b(?:java\.nio\.file\.)?(Paths\s*\.\s*get|Path\s*\.\s*of)\s*\(|\b(?:java\.io\.)?(File\s*\.\s*createTempFile)\s*\(/g;
const URI_ARG = /\bURI\b|\.toURI\s*\(|\buri\b/;
const STRING_RESULT = /\.(?:getPath|getAbsolutePath|getCanonicalPath|toString|getParameter|getProperty|getString|getName)\s*\([^()]*\)\s*$/;

function splitArgs(code, open) {
  const close = matchingParen(code, open);
  if (close < 0) return [];
  const args = [];
  let depth = 0;
  let start = open + 1;
  for (let i = open + 1; i < close; i++) {
    const c = code[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ',' && depth === 0) { args.push({ from: start, to: i }); start = i + 1; }
  }
  if (code.slice(start, close).trim()) args.push({ from: start, to: close });
  return args;
}

/** Declared type of each simple name (`File f`, `String name`), and names bound to compile-time constant strings. */
function javaDeclarations(code) {
  const types = new Map();
  const re = /\b(File|String|URI|Path|URL)\s+([A-Za-z_$][\w$]*)\s*[=;,)]/g;
  let m;
  while ((m = re.exec(code))) types.set(m[2], m[1]);
  const constants = new Set();
  const cre = /\bfinal\s+(?:static\s+)?String\s+([A-Za-z_$][\w$]*)\s*=\s*([^;]*);/g;
  while ((m = cre.exec(code))) if (/^\s*"[^"]*"(?:\s*\+\s*"[^"]*")*\s*$/.test(m[2])) constants.add(m[1]);
  return { types, constants };
}

/** Whether an argument (comments and string contents blanked) is a compile-time constant: literals, constants and `+` only. */
function isConstantArg(text, constants) {
  const rest = text.replace(/"[^"\n]*"/g, ' ').replace(/'[^'\n]*'/g, ' ');
  const tokens = rest.split(/[\s+()]+/).filter(Boolean);
  return tokens.every((t) => constants.has(t) || /^(?:[\w$]+\.)*[A-Z][A-Z0-9_]*$/.test(t));
}

function argType(text, decls) {
  const t = text.trim();
  if (/^new\s+(?:java\.io\.)?File\s*\(/.test(t) || /\.(?:getParentFile|getAbsoluteFile|getCanonicalFile|toFile)\s*\(\s*\)$/.test(t)) return 'File';
  if (t.includes('"') || t.includes('+') || STRING_RESULT.test(t)) return 'String';
  if (/^[A-Za-z_$][\w$]*$/.test(t)) return decls.types.get(t) || null;
  return null;
}

/** findsecbugs:PATH_TRAVERSAL_IN/_OUT candidates: a file-system API given a name that is not a compile-time constant. */
function findPathTraversal(code) {
  const decls = javaDeclarations(code);
  const out = [];
  let m;
  PATH_SINK_RE.lastIndex = 0;
  while ((m = PATH_SINK_RE.exec(code))) {
    const name = (m[1] || m[2] || m[3]).replace(/\s+/g, '');
    const sink = PATH_SINKS[name];
    const args = splitArgs(code, m.index + m[0].length - 1).map((a) => code.slice(a.from, a.to));
    if (!args.length) continue;
    const types = args.map((a) => argType(a, decls));
    if (args.length === 1 && (URI_ARG.test(args[0]) || ['URI', 'URL', 'Path'].includes(types[0]))) continue;
    if (sink.stringOnly && types[0] !== 'String') continue;
    const firstIsFile = sink.first && args.length === 2 && types[0] !== 'String';
    let checked = args.slice(0, sink.args || args.length);
    if (firstIsFile) checked = args.slice(1);
    if (checked.every((a) => isConstantArg(a, decls.constants))) continue;
    out.push({ idx: m.index, kind: sink.kind, sig: sink.sig(args.length, firstIsFile) });
  }
  return out;
}

const HTTP_FACTORY_RE = /\bHttpClients\s*\.\s*(?:createDefault|createSystem|createMinimal)\s*\(|\bnew\s+(?:[\w.]+\.)?(?:DefaultHttpClient|SystemDefaultHttpClient)\s*\(/g;
const HTTP_BUILDER_RE = /\b(?:HttpClientBuilder\s*\.\s*create|HttpClients\s*\.\s*custom)\s*\(/g;
const OPEN_CONNECTION_RE = /\.\s*openConnection\s*\(/g;

/** CQRules:ConnectionTimeoutMechanism candidates: HTTP clients and URL connections without connect and socket timeouts in the file. */
function findMissingTimeouts(code) {
  const out = [];
  const has = (re) => re.test(code);
  const apacheTimeouts = has(/\bsetDefaultRequestConfig\s*\(/) || (has(/\bsetConnectTimeout\s*\(/) && has(/\bset(?:Socket|Response)Timeout\s*\(|\bsetSoTimeout\s*\(/));
  const legacyParams = has(/\bsetConnectionTimeout\s*\(/) && has(/\bsetSoTimeout\s*\(/);
  const push = (re, ok, kind) => {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(code))) if (!ok(m[0])) out.push({ idx: m.index, kind });
  };
  push(HTTP_FACTORY_RE, (s) => /DefaultHttpClient/.test(s) && legacyParams, 'client');
  push(HTTP_BUILDER_RE, () => apacheTimeouts, 'client');
  if (/\bHttpClientBuilderFactory\b/.test(code)) push(/\b[A-Za-z_$][\w$]*\s*\.\s*newBuilder\s*\(\s*\)/g, () => apacheTimeouts, 'client');
  if (/\bimport\s+org\.apache\.commons\.httpclient\.HttpClient\s*;/.test(code)) push(/\bnew\s+HttpClient\s*\(/g, () => legacyParams, 'client');
  push(OPEN_CONNECTION_RE, () => has(/\bsetConnectTimeout\s*\(/) && has(/\bsetReadTimeout\s*\(/), 'connection');
  return out;
}

/**
 * Java findings beyond the Blocker bugs: Find Security Bugs path traversal (main and test code; Cloud Manager
 * scans both) and, in main code only, HTTP clients without timeouts.
 */
function scanJavaRules(src, { test = false } = {}) {
  const code = stripCommentsAndStrings(src);
  const out = [];
  for (const s of findPathTraversal(code)) {
    out.push({ rule: `findsecbugs:PATH_TRAVERSAL_${s.kind}`, line: lineAt(code, s.idx),
      message: `This API (${s.sig}) ${s.kind === 'IN' ? 'reads a file' : 'writes to a file'} whose location might be specified by user input`, fix: SAFE_PATH });
  }
  if (test) return out;
  for (const t of findMissingTimeouts(code)) {
    out.push({ rule: 'CQRules:ConnectionTimeoutMechanism', line: lineAt(code, t.idx),
      message: t.kind === 'client' ? 'HttpClient instances should always have socket and connect timeouts' : 'URLConnection is opened without both a connect and a read timeout',
      fix: TIMEOUT_FIX });
  }
  return out;
}

// ── Static checks: content packages ──────────────────────────────────────────

function checkOakIndexes(root) {
  const findings = [];
  const sep = path.sep;
  const files = walkFiles(root, (f) => f.includes(`${sep}jcr_root${sep}_oak_index${sep}`) && path.basename(f) === '.content.xml');
  for (const file of files) {
    const xml = fs.readFileSync(file, 'utf8');
    const tree = parseVaultXml(xml);
    const visit = (node, dirName) => {
      for (const child of node.children) {
        if (child.attrs['jcr:primaryType'] === 'oak:QueryIndexDefinition') {
          const name = child.name === 'jcr:root' ? dirName : child.name;
          checkIndex(child, name, file, xml, findings, root);
        }
        visit(child, dirName);
      }
    };
    visit(tree, path.basename(path.dirname(file)));
  }
  return findings;
}

function checkIndex(node, name, file, xml, findings, root) {
  const at = { file: rel(root, file), line: lineAt(xml, node.index), jcrPath: `/oak:index/${name}` };
  const type = vaultValue(node.attrs.type);
  const asyncV = vaultValue(node.attrs.async);
  const base = name.split('-')[0];
  const add = (rule, message, fix) => findings.push({ rule, severity: 'gate', ...at, message: `${name}: ${message}`, fix });
  if (type !== 'lucene') {
    add('IndexType', `index type is '${type || '(missing)'}'; custom index definitions must be type lucene (Blocker).`,
      'Convert the definition with Branch F (oakIndex) to a Lucene index.');
    return;
  }
  if (!asyncV || !/\basync\b/.test(asyncV)) {
    add('IndexAsyncProperty', 'Lucene index without an async property is synchronous (Blocker).', 'Add async="[async,nrt]" (or "[async]").');
  }
  if (['damAssetLucene', 'lucene', 'graphqlConfig'].includes(base)) {
    const tika = node.children.find((c) => c.name === 'tika');
    const hasTika = (tika && tika.children.some((c) => c.name === 'config.xml'))
      || fs.existsSync(path.join(path.dirname(file), node.name === 'jcr:root' ? '' : name, 'tika', 'config.xml'));
    if (!hasTika) {
      add('IndexTikaNode', `customization of ${base} has no tika/config.xml (Blocker).`,
        'Add the tika node with the Cloud Service config.xml (Branch F ships it in resources/tika/config.xml).');
    }
  }
  if (base === 'damAssetLucene') {
    if (!/visualSimilaritySearch/.test(node.attrs.tags || '')) {
      add('IndexDamAssetLucene', 'damAssetLucene customization lacks tags=[visualSimilaritySearch] (Blocker).', 'Add tags="[visualSimilaritySearch]".');
    }
    if (node.attrs.queryPaths != null) {
      add('IndexDamAssetLucene', 'damAssetLucene customization must not specify queryPaths (Blocker).', 'Remove queryPaths.');
    }
  }
}

function checkBannedPaths(root) {
  const findings = [];
  const filters = walkFiles(root, (f) => f.endsWith(path.join('META-INF', 'vault', 'filter.xml')));
  for (const file of filters) {
    const xml = stripXmlComments(fs.readFileSync(file, 'utf8'));
    const re = /<filter\b[^>]*\broot\s*=\s*"(\/libs(?:\/[^"]*)?)"/g;
    let m;
    while ((m = re.exec(xml))) {
      findings.push({ rule: 'BannedPath', severity: 'critical', file: rel(root, file), line: lineAt(xml, m.index),
        message: `Package filter installs content under ${m[1]} (Critical: customer packages must not modify /libs).`,
        fix: 'Overlay the node under /apps instead, and drop the /libs filter root.' });
    }
  }
  return findings;
}

// ── Modules ──────────────────────────────────────────────────────────────────

function javaModules(root, poms) {
  const modules = [];
  for (const pom of poms) {
    const mainDir = path.join(pom.dir, 'src', 'main', 'java');
    if (!fs.existsSync(mainDir)) continue;
    const mainFiles = collectJavaFiles(mainDir);
    if (!mainFiles.length) continue;
    const testDir = path.join(pom.dir, 'src', 'test', 'java');
    const testFiles = fs.existsSync(testDir) ? walkFiles(testDir, (f) => f.endsWith('.java')) : [];
    const estimatedLines = mainFiles.reduce((n, f) => n + estimateExecutableLines(fs.readFileSync(f, 'utf8')), 0);
    modules.push({ dir: pom.dir, name: rel(root, pom.dir) || '.', mainFiles, testFiles, testFileCount: testFiles.length, estimatedLines });
  }
  return modules;
}

// ── Coverage mode ────────────────────────────────────────────────────────────

function counters(fragment) {
  const out = {};
  const re = /<counter\s+type="(\w+)"\s+missed="(\d+)"\s+covered="(\d+)"\s*\/>/g;
  let m;
  while ((m = re.exec(fragment))) out[m[1]] = { missed: +m[2], covered: +m[3] };
  return out;
}

/** Report- and class-level LINE/BRANCH counters from a JaCoCo XML report. */
function parseJacocoXml(xml) {
  const lastChild = Math.max(xml.lastIndexOf('</package>'), xml.lastIndexOf('</group>'), xml.lastIndexOf('<sessioninfo'));
  const total = counters(xml.slice(lastChild));
  const classes = [];
  const pkgRe = /<package\s+name="([^"]*)"\s*>([\s\S]*?)<\/package>/g;
  let p;
  while ((p = pkgRe.exec(xml))) {
    const clsRe = /<class\s+name="([^"]*)"(?:\s+sourcefilename="([^"]*)")?[^>]*>([\s\S]*?)<\/class>/g;
    let c;
    while ((c = clsRe.exec(p[2]))) {
      const own = counters(c[3].slice(c[3].lastIndexOf('</method>') + 1));
      classes.push({ name: c[1].replace(/\//g, '.'), pkg: p[1], source: c[2] || null, line: own.LINE || { missed: 0, covered: 0 }, branch: own.BRANCH || { missed: 0, covered: 0 } });
    }
  }
  return { line: total.LINE || { missed: 0, covered: 0 }, branch: total.BRANCH || { missed: 0, covered: 0 }, classes };
}

function surefireStats(moduleDir) {
  const dir = path.join(moduleDir, 'target', 'surefire-reports');
  const stats = { tests: 0, skipped: 0, failures: 0, errors: 0, found: false };
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => /^TEST-.*\.xml$/.test(f)); } catch { return stats; }
  for (const f of files) {
    const head = fs.readFileSync(path.join(dir, f), 'utf8').match(/<testsuite\b[^>]*>/);
    if (!head) continue;
    stats.found = true;
    for (const k of ['tests', 'skipped', 'failures', 'errors']) {
      const m = head[0].match(new RegExp(`\\b${k}="(\\d+)"`));
      if (m) stats[k] += +m[1];
    }
  }
  return stats;
}

function changedFiles(root, base) {
  const run = (args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' });
  const top = fs.realpathSync(run(['rev-parse', '--show-toplevel']).trim());
  // Both lists are repo-relative: diff always is, ls-files only with --full-name.
  const names = `${run(['diff', '--name-only', base])}\n${run(['ls-files', '--others', '--exclude-standard', '--full-name'])}`;
  return new Set(names.split('\n').filter(Boolean).map((f) => path.resolve(top, f)));
}

function measureCoverage(root, modules, target, changed) {
  const findings = [];
  const rows = [];
  let covered = 0;
  let total = 0;
  let estimatedUnits = 0;
  const classes = [];
  const skippedTotal = { skipped: 0 };

  for (const mod of modules) {
    const xmlFile = path.join(mod.dir, 'target', 'site', 'jacoco', 'jacoco.xml');
    const execFile = path.join(mod.dir, 'target', 'jacoco.exec');
    const tests = surefireStats(mod.dir);
    skippedTotal.skipped += tests.skipped;
    const row = { module: mod.name, tests: tests.tests, skipped: tests.skipped, status: '', coverage: null };
    if (fs.existsSync(xmlFile)) {
      const r = parseJacocoXml(fs.readFileSync(xmlFile, 'utf8'));
      const c = r.line.covered + r.branch.covered;
      const t = c + r.line.missed + r.branch.missed;
      covered += c;
      total += t;
      row.coverage = t ? (100 * c) / t : null;
      row.status = 'measured';
      if (tests.tests > 0 && c === 0 && t > 0) {
        row.status = 'agent-not-attached';
        findings.push({ rule: 'jacoco-agent-not-attached', severity: 'gate', file: mod.name, line: null,
          message: `${tests.tests} tests ran in ${mod.name} but JaCoCo recorded no covered line: the agent did not instrument the tests.`,
          fix: 'Check the argLine and jacoco-too-old findings above; then rebuild and rerun --coverage.' });
      }
      for (const k of r.classes) {
        const file = k.source ? path.join(mod.dir, 'src', 'main', 'java', ...k.pkg.split('/'), k.source) : null;
        classes.push({ ...k, module: mod.name, file: file ? rel(root, file) : null, changed: Boolean(file && changed && changed.has(file)) });
      }
    } else {
      // No report: Sonar still counts this module's lines, all uncovered.
      total += mod.estimatedLines;
      estimatedUnits += mod.estimatedLines;
      row.coverage = 0;
      if (tests.tests > 0 && !fs.existsSync(execFile)) {
        row.status = 'agent-not-attached';
        findings.push({ rule: 'jacoco-agent-not-attached', severity: 'gate', file: mod.name, line: null,
          message: `${tests.tests} tests ran in ${mod.name} but no target/jacoco.exec was written: the JaCoCo agent was not attached.`,
          fix: 'Fix the argLine / skip findings above, then rebuild with the Cloud Manager command.' });
      } else if (fs.existsSync(execFile)) {
        row.status = 'report-missing';
        findings.push({ rule: 'jacoco-report-missing', severity: 'warn', file: mod.name, line: null,
          message: `${mod.name} has jacoco.exec but no jacoco.xml; it was counted as uncovered.`,
          fix: 'Rerun the build including org.jacoco:jacoco-maven-plugin:report.' });
      } else {
        row.status = mod.testFileCount ? 'tests-not-run' : 'no-tests';
      }
    }
    rows.push(row);
  }

  if (skippedTotal.skipped > 1) {
    findings.push({ rule: 'skipped-unit-tests', severity: 'info', file: null, line: null,
      message: `${skippedTotal.skipped} skipped unit tests (Cloud Manager reports more than 1 as an Info issue).`,
      fix: 'Re-enable or delete @Disabled/@Ignore tests.' });
  }

  const pct = total ? (100 * covered) / total : null;
  const neededForTarget = pct == null ? 0 : Math.max(0, Math.ceil((target / 100) * total - covered));
  const neededForGate = pct == null ? 0 : Math.max(0, Math.ceil((GATE_COVERAGE / 100) * total - covered));
  if (pct != null && pct < GATE_COVERAGE) {
    findings.push({ rule: 'coverage-below-gate', severity: 'gate', file: null, line: null,
      message: `Estimated coverage ${pct.toFixed(1)}% is below the Cloud Manager gate of ${GATE_COVERAGE}%. About ${neededForGate} more covered lines/branches are needed (${neededForTarget} for the ${target}% target).`,
      fix: 'Follow the coverage step of references/cloud-manager-quality-gate.md, starting with the ranked classes.' });
  } else if (pct != null && pct < target) {
    findings.push({ rule: 'coverage-below-target', severity: 'warn', file: null, line: null,
      message: `Estimated coverage ${pct.toFixed(1)}% passes ${GATE_COVERAGE}% but is under the ${target}% safety margin (Sonar and the local count differ slightly).`,
      fix: `Add tests for about ${neededForTarget} more lines/branches.` });
  }

  const ranked = classes
    .map((k) => ({ ...k, missed: k.line.missed + k.branch.missed }))
    .filter((k) => k.missed > 0)
    .sort((a, b) => (b.changed - a.changed) || (b.missed - a.missed))
    .slice(0, 15);

  return {
    findings,
    coverage: { percent: pct, covered, total, estimatedUnits, target, gate: GATE_COVERAGE, neededForTarget, neededForGate, modules: rows, topUncovered: ranked },
  };
}

// ── Orchestration ────────────────────────────────────────────────────────────

const NOT_CHECKED = [
  'Maintainability rating (fails below A): it depends on the technical-debt ratio',
  'Security rating beyond path traversal: Cloud Manager runs every Find Security Bugs and SonarQube vulnerability rule',
  'Data-flow bug rules (for example java:S2259 null dereference, java:S3655, findbugs:IS2_INCONSISTENT_SYNC) and every other SonarQube, AEM and OakPAL rule not in the list below',
  'Packages and libraries the build embeds from third parties (Cloud Manager scans them too)',
];

const NOT_CHECKED_WITH_CM = [
  'Maintainability rating (fails below A): it depends on the technical-debt ratio, which the issues export does not contain',
  'Changes made after Cloud Manager\'s scan: the export is a snapshot, so only the next pipeline run confirms a fix',
];

const RULES_CHECKED_LOCALLY = Object.keys(CM_RULES);

/** Groups, artifactIds and content-package names of the project's own modules, to tell third-party package issues apart. */
function ownArtifacts(poms) {
  const artifacts = new Set();
  const groups = new Set();
  for (const pom of poms) {
    const props = propsFor(pom, poms);
    const own = pom.xml.replace(OWN_SECTIONS, '');
    const parent = blocksOf(pom.xml, 'parent')[0];
    const id = tagValue(own, 'artifactId');
    const group = tagValue(own, 'groupId') || (parent ? tagValue(parent.text, 'groupId') : null);
    if (id) artifacts.add(resolve(id, props));
    if (group) groups.add(resolve(group, props));
    for (const p of pom.plugins.filter((x) => /^(filevault-package|content-package)-maven-plugin$/.test(x.artifactId || ''))) {
      const name = tagValue(p.text, 'name');
      const pkgGroup = tagValue(p.text, 'group');
      if (name) artifacts.add(resolve(name, props));
      if (pkgGroup) groups.add(resolve(pkgGroup, props));
    }
  }
  return { artifacts, groups };
}

function jcrRootFiles(root) {
  return walkFiles(root, (f) => f.includes(`${path.sep}jcr_root${path.sep}`));
}

function runPrecheck(root, { coverage = false, target = DEFAULT_TARGET, base = null, cmIssues = null } = {}) {
  const absRoot = fs.realpathSync(path.resolve(root));
  const poms = collectPoms(absRoot);
  const warnings = [];
  if (!poms.length) warnings.push('No pom.xml found under the project root: tooling and coverage checks were skipped.');

  const jdk = detectJdk(absRoot, poms);
  const findings = [...checkTooling(absRoot, poms, jdk), ...checkOakIndexes(absRoot), ...checkBannedPaths(absRoot), ...checkContentRules(absRoot, jcrRootFiles(absRoot))];

  let changed = null;
  if (base) {
    try { changed = changedFiles(absRoot, base); } catch (e) { warnings.push(`--base ${base}: git diff failed (${e.message.split('\n')[0]}); classes are not marked as changed.`); }
  }

  const modules = javaModules(absRoot, poms);
  for (const mod of modules) {
    const at = (f) => ({ file: rel(absRoot, f), changed: Boolean(changed && changed.has(f)) });
    for (const f of mod.mainFiles) {
      const src = fs.readFileSync(f, 'utf8');
      for (const b of scanJavaBlockers(src, { jdk: jdk.effective })) findings.push({ ...b, severity: b.severity || 'gate', ...at(f) });
      for (const b of scanJavaRules(src)) findings.push({ ...b, ...at(f) });
    }
    for (const f of mod.testFiles) {
      for (const b of scanJavaRules(fs.readFileSync(f, 'utf8'), { test: true })) findings.push({ ...b, ...at(f), test: true });
    }
    if (!mod.testFileCount) {
      findings.push({ rule: 'module-without-tests', severity: 'info', file: mod.name, line: null,
        message: `${mod.name} has main Java code (~${mod.estimatedLines} executable lines) and no tests: it counts as 0% covered.`,
        fix: 'Covered by the coverage step when the overall figure is short.' });
    }
  }
  // Cloud Manager's type and severity, and the precheck severity they imply, for every locally checked rule.
  for (const f of findings) {
    const meta = cmMeta(f.rule);
    if (meta) Object.assign(f, { type: meta.type, cmSeverity: meta.cmSeverity, severity: meta.severity });
  }
  const predicted = { ...ratingsOf(findings), basis: 'local' };

  let cov = null;
  if (coverage) {
    const r = measureCoverage(absRoot, modules, target, changed);
    findings.push(...r.findings);
    cov = r.coverage;
  }

  let cmScan = null;
  let comparison = null;
  if (cmIssues) {
    const cm = readCmIssues(fs.readFileSync(cmIssues, 'utf8'), absRoot);
    markThirdParty(cm.findings, ownArtifacts(poms));
    comparison = compareWithCm(findings, cm.findings);
    mergeCmFindings(findings, cm.findings, comparison);
    cmScan = { file: path.basename(cmIssues), ...cm.scan, thirdParty: cm.findings.filter((f) => f.thirdParty).length };
  }

  findings.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  const result = { root: absRoot, status: null, jdk, findings, coverage: cov, warnings, notChecked: cmScan ? NOT_CHECKED_WITH_CM : NOT_CHECKED, delta: null, cmScan, predicted,
    comparison: comparison && { summary: comparison.summary, byRule: comparison.byRule, gaps: comparison.gaps, localOnly: comparison.localOnly } };
  result.status = computeStatus(result);
  return result;
}

/** Status over the findings that count: all of them, or only the new ones once a baseline is applied. */
function computeStatus(result) {
  const live = result.findings.filter((f) => !f.inherited);
  if (live.some((f) => f.severity === 'gate')) return 'fail';
  if (!result.coverage) return 'unverified';
  return live.some((f) => f.severity === 'critical' || f.rule === 'coverage-below-target') ? 'at-risk' : 'ready';
}

// ── Baseline (runbook) and delta (pattern sessions) ──────────────────────────

const TOOLING_RULES = new Set(['argline-drops-jacoco-agent', 'argline-early-evaluation', 'jacoco-too-old', 'jacoco-skipped', 'tests-skipped', 'test-failures-ignored', 'cm-java-version-missing', 'cm-java-version-invalid', 'cm-maven-repository']);

const baselineKey = (f) => `${f.rule}|${f.file || ''}`;
// The Cloud Manager rules a baseline without a `rules` list (written before the list was stored) checked.
const LEGACY_BASELINE_RULES = ['java:S2095', 'java:S2168', 'java:S2276', 'AEM Rules:AEM-3', 'IndexType', 'IndexAsyncProperty', 'IndexTikaNode', 'IndexDamAssetLucene', 'BannedPath'];

/** Compact snapshot stored by the runbook as `cmReadiness` (paths are project-relative). */
function readinessBaseline(result, generatedAt = new Date().toISOString()) {
  return {
    generatedAt,
    status: result.status,
    rules: RULES_CHECKED_LOCALLY,
    jdk: result.jdk,
    findings: result.findings.map(({ rule, severity, file, line, message }) => ({ rule, severity, file, line, message })),
    warnings: result.warnings,
  };
}

/**
 * Mark findings already present in the baseline as `inherited` (matched by rule and file, with
 * counts, since lines move when code is edited) and recompute the status over the new ones only.
 */
function applyBaseline(result, baseline) {
  const remaining = new Map();
  for (const f of (baseline && baseline.findings) || []) remaining.set(baselineKey(f), (remaining.get(baselineKey(f)) || 0) + 1);
  // A baseline written before a rule was checked cannot tell old findings of that rule from new ones: count them as inherited.
  const checked = new Set((baseline && baseline.rules) || LEGACY_BASELINE_RULES);
  let unbaselined = 0;
  for (const f of result.findings) {
    const n = remaining.get(baselineKey(f)) || 0;
    f.inherited = n > 0;
    if (n > 0) remaining.set(baselineKey(f), n - 1);
    else if (CM_RULES[f.rule] && !checked.has(f.rule)) { f.inherited = true; unbaselined += 1; }
  }
  if (unbaselined) {
    result.warnings.push(`${unbaselined} finding(s) come from rules the runbook baseline did not check yet; they are listed as inherited. Regenerate the runbook (Step 0) to baseline them.`);
  }
  const resolved = [...remaining.values()].reduce((a, b) => a + b, 0);
  result.delta = {
    baselineAt: baseline ? baseline.generatedAt : null,
    newCount: result.findings.filter((f) => !f.inherited).length,
    inheritedCount: result.findings.filter((f) => f.inherited).length,
    resolvedCount: resolved,
  };
  result.status = computeStatus(result);
  return result;
}

function readBaselineFile(file) {
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!json.cmReadiness || !Array.isArray(json.cmReadiness.findings)) {
    throw new Error(`${file} has no cmReadiness baseline; regenerate the runbook (Step 0).`);
  }
  return json.cmReadiness;
}

/** The runbook's "Cloud Manager readiness" section, from a `readinessBaseline` (or a not-run marker). */
function renderReadinessSection(cm) {
  const out = ['## Cloud Manager readiness', ''];
  if (!cm || cm.status === 'not-run') {
    out.push(`> The readiness check did not run${cm && cm.error ? `: ${cm.error}` : ''}. Run \`node scripts/cm-quality-precheck.js <projectRoot>\` before pushing.`, '');
    return out;
  }
  out.push('> Predicts the Cloud Manager Code Quality step (reliability rating, coverage) from source; no build was run.');
  out.push('> This is the baseline: pattern sessions report only what they add to it. Coverage is measured before you push.', '');
  const row = (f) => `| \`${f.rule}\` | ${f.file ? `\`${f.file}${f.line ? `:${f.line}` : ''}\`` : '—'} | ${String(f.message || '').replace(/\|/g, '\\|')} |`;
  const table = (list) => [...collapsible(['| Rule | Location | Why |', '|------|----------|-----|'], list.map(row), { noun: 'more findings' }), ''];
  const tooling = cm.findings.filter((f) => TOOLING_RULES.has(f.rule) && f.severity !== 'info');
  const blockers = cm.findings.filter((f) => f.severity === 'gate' && !TOOLING_RULES.has(f.rule));
  const critical = cm.findings.filter((f) => f.severity === 'critical');
  const untested = cm.findings.filter((f) => f.rule === 'module-without-tests');

  if (tooling.length) {
    out.push('### Pre-flight — fix before any pattern', '', 'These settings make Cloud Manager measure 0% coverage however many tests pass, so every later coverage figure depends on them.', '');
    out.push(...table(tooling), '```', 'Fix the Cloud Manager pre-flight items from the migration runbook.', '```', '');
  }
  if (blockers.length) {
    out.push('### Reliability Blockers and Security vulnerabilities already in the code', '', 'One Blocker bug, or one Major vulnerability, fails the pipeline and cannot be overridden. These are local predictions: each is confirmed before it is edited.', '');
    out.push(...table(blockers), '```', 'Fix the reliability Blockers listed in the migration runbook.', '```', '');
  }
  if (critical.length) out.push('### Critical (fix; one step from failing)', '', ...table(critical));
  if (untested.length) {
    out.push('### Coverage debt', '', 'Cloud Manager counts these modules as 0% covered. The full figure is measured before you push.', '');
    out.push(...collapsible([], untested.map((f) => `- ${f.message}`), { noun: 'more modules' }));
    out.push('');
  }
  if (!tooling.length && !blockers.length && !critical.length) out.push('No pre-flight issue or Blocker found.', '');
  out.push('Before you push:', '', '```', 'Am I ready to push to Cloud Manager?', '```', '');
  return out;
}

function renderMarkdown(r) {
  const out = [];
  const label = { fail: 'FAIL — Cloud Manager would fail or pause the Code Quality step', 'at-risk': 'AT RISK', ready: 'READY (local estimate)', unverified: 'NO STATIC BLOCKER — coverage not measured yet (run with --coverage after the Cloud Manager build)' };
  const sessionLabel = { fail: 'NEW GATE ISSUE — introduced since the runbook baseline; fix it before closing this session', unverified: 'NO NEW GATE ISSUE since the runbook baseline', 'at-risk': 'AT RISK — new Critical finding since the runbook baseline', ready: 'READY (local estimate)' };
  out.push('# Cloud Manager code-quality precheck', '', `**Status:** ${(r.delta ? sessionLabel : label)[r.status]}`, '');
  if (r.delta) {
    out.push(`Compared with the runbook baseline${r.delta.baselineAt ? ` of ${r.delta.baselineAt}` : ''}: **${r.delta.newCount} new**, ${r.delta.inheritedCount} inherited (tracked in the runbook), ${r.delta.resolvedCount} resolved.`, '');
  }
  out.push(`JDK: Cloud Manager ${r.jdk.cloudManager || 'not set (.cloudmanager/java-version)'}, compiler target ${r.jdk.compiler || 'unknown'}.`, '');
  if (r.predicted) {
    const p = r.predicted;
    const verdict = (x) => (x.fails ? '**predicted fail**' : 'no failure predicted');
    out.push('## Local prediction', '',
      'Predicted from the rules this precheck checks locally (listed at the end), not from Cloud Manager. Cloud Manager checks more rules, so its ratings can be worse; a local heuristic can also flag a site Cloud Manager does not.', '',
      '| Metric | Predicted rating | Fails | Prediction |', '|---|---|---|---|',
      `| Security | ${p.security.rating} | below B | ${verdict(p.security)} |`,
      `| Reliability | ${p.reliability.rating} | below D | ${verdict(p.reliability)} |`,
      '| Maintainability | — | below A | not predicted |', '');
  }
  if (r.csv) {
    out.push(`Cloud Manager issues-export CSV: \`${r.csv.file}\` (${r.csv.count} ${r.csv.count === 1 ? 'issue' : 'issues'}). It lists only the rules this precheck checks, so an empty file does not mean Cloud Manager passes.`, '');
  }
  if (r.cmScan) out.push(...renderCmScanSection(r.cmScan, r.findings.filter((f) => f.source === 'cloud-manager')));
  if (r.comparison) out.push(...renderComparisonSection(r.comparison));
  const groups = [['gate', 'Gate failures — fix before pushing'], ['critical', 'Critical — fix (one step from failing)'], ['warn', 'Warnings'], ['info', 'Info']];
  const shown = r.findings.filter((f) => !f.inherited && f.source !== 'cloud-manager');
  for (const [sev, title] of groups) {
    const list = shown.filter((f) => f.severity === sev);
    if (!list.length) continue;
    out.push(`## ${r.delta ? `New: ${title}` : title}${r.cmScan ? ' (local prediction)' : ''}`, '');
    const item = (f) => {
      const loc = f.file ? `\`${f.file}${f.line ? `:${f.line}` : ''}\`` : '';
      return `- **${f.rule}** ${loc}${f.changed ? ' *(changed)*' : ''}${f.test ? ' *(test code)*' : ''} — ${/[.!?]$/.test(f.message) ? f.message : `${f.message}.`} Fix: ${f.fix}`;
    };
    out.push(...collapsible([], list.map(item), { noun: 'more findings', limit: sev === 'info' ? 10 : 50 }));
    out.push('');
  }
  const inherited = r.findings.filter((f) => f.inherited);
  if (inherited.length) {
    const byRule = {};
    for (const f of inherited) byRule[f.rule] = (byRule[f.rule] || 0) + 1;
    out.push('## Inherited (already in the runbook baseline)', '', ...Object.entries(byRule).map(([rule, n]) => `- \`${rule}\` × ${n}`), '',
      'Not caused by this session. They still fail Cloud Manager until fixed; the runbook\'s Cloud Manager readiness section has the prompts.', '');
  }
  if (r.coverage) {
    const c = r.coverage;
    out.push('## Coverage', '');
    out.push(`Estimated Cloud Manager coverage: **${c.percent == null ? 'n/a' : `${c.percent.toFixed(1)}%`}** (gate ${c.gate}%, target ${c.target}%). Covered ${c.covered} of ${c.total} lines+branches${c.estimatedUnits ? `, of which ${c.estimatedUnits} estimated from modules without a JaCoCo report` : ''}.`, '');
    out.push('| Module | Status | Coverage | Tests | Skipped |', '|---|---|---|---|---|');
    for (const m of c.modules) out.push(`| ${m.module} | ${m.status} | ${m.coverage == null ? 'n/a' : `${m.coverage.toFixed(1)}%`} | ${m.tests} | ${m.skipped} |`);
    out.push('');
    if (c.topUncovered.length) {
      out.push('Classes to test first (changed classes first, then most missed lines+branches):', '');
      for (const k of c.topUncovered) out.push(`- \`${k.file || k.name}\` — ${k.missed} missed (lines ${k.line.missed}, branches ${k.branch.missed})${k.changed ? ' *(changed)*' : ''}`);
      out.push('');
    }
  }
  for (const w of r.warnings) out.push(`> ⚠️ ${w}`);
  if (r.warnings.length) out.push('');
  out.push('## Not evaluated locally', '', ...r.notChecked.map((n) => `- ${n}`), '');
  out.push(`Rules checked locally: ${RULES_CHECKED_LOCALLY.map((x) => `\`${x}\``).join(', ')}.`, '');
  out.push('Cloud Manager\'s own scan is authoritative; this is a prediction, and passing it does not guarantee that the pipeline passes.');
  return out.join('\n');
}

function parseArgs(argv) {
  const args = { root: null, coverage: false, target: DEFAULT_TARGET, base: null, baseline: null, cmIssues: null, csv: null, json: false, out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--coverage') args.coverage = true;
    else if (a === '--json') args.json = true;
    else if (a === '--target') args.target = Number(argv[++i]);
    else if (a === '--base') args.base = argv[++i];
    else if (a === '--baseline') args.baseline = argv[++i];
    else if (a === '--cm-issues') args.cmIssues = argv[++i] || '';
    else if (a === '--csv') args.csv = argv[++i] || '';
    else if (a === '--out') args.out = argv[++i];
    else if (!a.startsWith('--') && !args.root) args.root = a;
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!args.root) throw new Error('Missing <projectRoot>.');
  if (args.cmIssues === '') throw new Error('--cm-issues needs the issues CSV downloaded from Cloud Manager.');
  if (args.csv === '') throw new Error('--csv needs the file to write.');
  if (args.cmIssues && args.baseline) throw new Error('--cm-issues cannot be combined with --baseline: Cloud Manager\'s scan covers the whole codebase, not one session.');
  if (args.csv && args.cmIssues) throw new Error('--csv cannot be combined with --cm-issues: that file already is Cloud Manager\'s own export.');
  if (!(args.target >= GATE_COVERAGE && args.target <= 100)) throw new Error(`--target must be between ${GATE_COVERAGE} and 100.`);
  return args;
}

if (require.main === module) {
  const usage = 'Usage: node cm-quality-precheck.js <projectRoot> [--coverage] [--target <pct>] [--base <git-ref>] [--baseline <migration-runbook.json>] [--cm-issues <build_project_issues.csv>] [--csv <file.csv>] [--json] [--out <file.md>]';
  let args;
  let baseline = null;
  try {
    args = parseArgs(process.argv.slice(2));
    if (args.baseline) baseline = readBaselineFile(args.baseline);
  } catch (e) {
    process.stderr.write(`${e.message}\n${usage}\n`);
    process.exit(2);
  }
  if (!fs.existsSync(args.root)) { process.stderr.write(`No such directory: ${args.root}\n`); process.exit(2); }
  if (args.cmIssues && !fs.existsSync(args.cmIssues)) { process.stderr.write(`No such file: ${args.cmIssues}\n`); process.exit(2); }
  let result;
  try {
    result = runPrecheck(args.root, args);
  } catch (e) {
    if (e.code !== 'CM_ISSUES_FORMAT') throw e;
    process.stderr.write(`${args.cmIssues}: ${e.message}\n`);
    process.exit(2);
  }
  if (baseline) applyBaseline(result, baseline);
  if (args.csv) {
    const { text, count } = toCmCsv(result.findings, { packageOf: packageCoordinates(result.root, collectPoms(result.root)) });
    fs.writeFileSync(args.csv, text, 'utf8');
    result.csv = { file: path.basename(args.csv), count };
  }
  const md = renderMarkdown(result);
  if (args.out) fs.writeFileSync(args.out, `${md}\n`, 'utf8');
  process.stdout.write(args.json ? `${JSON.stringify(result, null, 2)}\n` : `${md}\n`);
  process.exit(result.status === 'fail' ? 1 : 0);
}

module.exports = {
  runPrecheck, renderMarkdown, scanJavaBlockers, scanJavaRules, estimateExecutableLines, parseJacocoXml, checkTooling,
  readinessBaseline, applyBaseline, renderReadinessSection, TOOLING_RULES,
  detectJdk, collectPoms, GATE_COVERAGE, DEFAULT_TARGET, JACOCO_MIN_FOR_JDK,
};
